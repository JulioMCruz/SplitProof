// Testnet only. No tokens, privileged roles or pool calls.
import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {createHash,randomBytes} from "node:crypto";
import {Networks,Operation,nativeToScVal,xdr} from "@stellar/stellar-sdk";
import {server,create,newVisitor,transact,send,patiently,codeOf} from "./src/stage.ts";
import {marketBook} from "./src/underwrite.ts";
import {depthTest} from "./src/blend-depth.ts";
import {units} from "./src/exit-model.ts";
const p=JSON.parse(await readFile("public/underwrite.json")).ticket.file.proposal;
const wasm=await readFile("public/wasm/joint_depth.wasm");
const digest=createHash("sha256").update(wasm).digest("hex");
assert.equal((await server.getNetwork()).passphrase,Networks.TESTNET);
const visitor=await patiently(newVisitor);
const me=visitor.address;
await mkdir("../target",{recursive:true});
const filename="../target/joint-depth-"+Date.now()+".json";
const run={network:"testnet",digest,source:me,steps:[]};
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
const deploy=(label,d,args)=>record(label,()=>create(visitor,d,args,randomBytes(32)));
const call=(label,c,f,args=[],auth=true)=>record(label,()=>send(visitor,c,f,args,auth));

await record("upload",()=>transact(visitor,"upload",Operation.uploadContractWasm({wasm}),false));
run.contract=await deploy("create",digest,[]);
assert.equal(await codeOf(run.contract),digest);
for (const cut of [0,4054,4055,4500,5500,0]){
 const scenario=depthTest(p.book,p.book.positions[1].account,"100",cut).scenario;
 const label=cut===0&&run.steps.length>2?"recover":"cut-"+cut;
 const v=await call(label,run.contract,"quote_b",[marketBook(p),nativeToScVal(cut,{type:"u32"})],false);
 assert.equal(v.cut,cut);
 for (const [a,b] of Object.entries({together:"together",group:"sharedRoom",offer:"proposed",account:"accountRoom",valuation:"valuation",deficit:"deficit"}))
   assert.equal(v[a],units(scenario[b]));
 console.log(cut,scenario.proposed);
}
console.log(run.contract,filename);
