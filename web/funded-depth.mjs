// Testnet only. Four ephemeral accounts, one operator and synthetic assets.
import deployment from "../deployments/testnet.json" with {type:"json"};
import joint from "./public/joint-depth.json" with {type:"json"};
import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {createHash,randomBytes} from "node:crypto";
import {Address,Networks,Operation,nativeToScVal,xdr} from "@stellar/stellar-sdk";
import {server,create,newVisitor,transact,send,patiently,codeOf} from "./src/stage.ts";
import {marketBook} from "./src/underwrite.ts";
const p=JSON.parse(await readFile("public/underwrite.json")).ticket.file.proposal;
const wasm=await readFile("public/wasm/funded_depth.wasm");
const digest=createHash("sha256").update(wasm).digest("hex");
assert.equal((await server.getNetwork()).passphrase,Networks.TESTNET);

const pricing=joint.contract;
assert.equal(await codeOf(pricing),joint.digest);
const book=marketBook(p);
const u=n=>nativeToScVal(n,{type:"u32"}), i=n=>nativeToScVal(BigInt(n),{type:"i128"});
const addr=a=>new Address(a).toScVal();
const code=k=>nativeToScVal(Buffer.from(deployment.wasm[k],"hex"));
const [B,C,lender,maker]=await Promise.all(Array.from({length:4},()=>patiently(newVisitor)));
const people={first:B.address,lender:lender.address,maker:maker.address,second:C.address};
const map=xdr.ScVal.scvMap(Object.entries(people).map(([k,v])=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:addr(v)})));
await mkdir("../target",{recursive:true});
const filename="../target/funded-depth-"+Date.now()+".json";
const run={network:"testnet",digest,pricing,people,steps:[]};
async function persist(){await writeFile(filename,JSON.stringify(run,null,2)+"\n")}
async function record(label,fn){
 console.log("start",label);
 const {hash,value}=await patiently(fn);
 const tx=await patiently(async()=>{const t=await server.getTransaction(hash);assert.equal(t.status,"SUCCESS");return t});
 const preimage=new xdr.InvokeHostFunctionSuccessPreImage({returnValue:tx.returnValue,events:tx.events.contractEventsXdr.flat()}).toXDR("base64");
 const step={label,hash,time:Number(tx.createdAt),ledger:tx.ledger,preimage,envelope:tx.envelopeXdr.toXDR("base64")};
 console.log(label,tx.ledger,hash);
 run.steps.push(step);await persist()
 return value;
}

const call=(label,v,method,args=[])=>record(label,()=>send(v,run.contract,method,args,true));
await record("upload",()=>transact(lender,"upload",Operation.uploadContractWasm({wasm}),false));
run.contract=await record("create",()=>create(lender,digest,[map,addr(pricing),code("share_token"),code("blend_pool_v2"),code("demo_feed"),addr(deployment.backstop)],randomBytes(32)));
assert.equal(await codeOf(run.contract),digest);
run.desk=await call("seed",lender,"seed");
assert.equal(await codeOf(run.desk.pool),deployment.wasm.blend_pool_v2);
const fund=(r,amount)=>call("fund"+amount,maker,"fund",[u(r),i(amount*1e7),u(4500)]);
const draw=async(label,r,v,n,status)=>{
 const result=await call(label,v,"draw",[u(r),addr(v.address),i(n),book]);
 console.log(label,result.limit,result.paid,result.lot);
 assert.equal(result.code,status);
};
const close=(label,r,v,sell)=>call(label,v,"close",[u(r),addr(v.address),nativeToScVal(sell)]);
const release=async(label,r,ok)=>assert.equal((await call(label,maker,"release",[u(r)]))[0],ok);
await fund(1,70);
await draw("overB",1,B,534448540,3);
await draw("payB",1,B,534448539,0);
await draw("repeatB",1,B,1,2);
await draw("blockedC",1,C,1,3);
await release("earlyRefund",1,false);
await close("repayB",1,B,false);
await draw("afterRepay",1,B,1,2);
await release("refund70",1,true);
await fund(2,60);
await draw("oldRound",1,B,1,1);
await draw("partialB",2,B,427500000,0);
await draw("overC",2,C,100000000,3);
await draw("edgeC",2,C,85500001,3);
await draw("payC",2,C,85500000,0);
await draw("repeatC",2,C,1,2);
await close("sellB",2,B,true);
await release("lockedRefund",2,false);
await close("sellC",2,C,true);
await release("finish",2,true);
console.log(run.contract,filename);
