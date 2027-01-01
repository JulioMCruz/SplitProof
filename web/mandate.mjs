// Testnet only. Two separate processes each construct their own transactions.
// The operator process never accepts a transaction, contract id or signing request from the borrower.
import {fork} from "node:child_process";
import {once} from "node:events";
import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {createHash,randomBytes} from "node:crypto";
import {Address,Networks,Operation,nativeToScVal,xdr,StrKey} from "@stellar/stellar-sdk";
import deployment from "../deployments/testnet.json" with {type:"json"};
import {server,create,newVisitor,transact,send,patiently,codeOf} from "./src/stage.ts";
import sample from "./src/blend-depth-sample.json" with {type:"json"};
import {depthTest} from "./src/blend-depth.ts";
import {units} from "./src/exit-model.ts";
const sha = b=>createHash("sha256").update(b).digest("hex");
const wasm=await readFile("public/wasm/mandate.wasm");
const digest=sha(wasm);
const limit=units(depthTest(sample.book,sample.book.positions[1].account,"100",4500).scenario.proposed);
assert.equal(limit,534448539n);
const addr=a=>new Address(a).toScVal(),u=n=>nativeToScVal(n,{type:"u32"}),i=n=>nativeToScVal(BigInt(n),{type:"i128"});
const map=o=>xdr.ScVal.scvMap(Object.entries(o).sort(([a],[b])=>a<b?-1:1).map(([k,val])=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val})));
const reserve=(index,c,l)=>map({index:u(index),decimals:u(7),c_factor:u(c),l_factor:u(l),util:u(5000000),max_util:u(9500000),r_base:u(1000),r_one:u(500000),r_two:u(1000000),r_three:u(5000000),reactivity:u(0),supply_cap:i(9223372036854775807n),enabled:nativeToScVal(true)});
const submit=(a,asset,type,n)=>[addr(a),addr(a),addr(a),xdr.ScVal.scvVec([map({address:addr(asset),request_type:u(type),amount:i(n)})])];
const unit=10000000n;
assert.equal((await server.getNetwork()).passphrase,Networks.TESTNET);
const visitor=await patiently(newVisitor);
const me=visitor.address;
await mkdir("../target",{recursive:true});
const filename="../target/mandate-"+Date.now()+".json";
const run={network:"testnet",digest,steps:[]};
async function persist(){await writeFile(filename,JSON.stringify(run,null,2)+"\n")}
async function record(label,fn){
 console.log("start",label);
 const {hash,value}=await patiently(fn);
 const tx=await patiently(async()=>{const t=await server.getTransaction(hash);assert.equal(t.status,"SUCCESS");return t});
 const preimage=new xdr.InvokeHostFunctionSuccessPreImage({returnValue:tx.returnValue,events:tx.events.contractEventsXdr.flat()}).toXDR("base64");
 const step={label,hash,time:Number(tx.createdAt),ledger:tx.ledger,preimage,envelope:tx.envelopeXdr.toXDR("base64")};
 console.log(label,tx.ledger,hash);
 if(process.send)process.send({step});else {run.steps.push(step);await persist()}
 return value;
}
const deploy=(label,d,args)=>record(label,()=>create(visitor,d,args,randomBytes(32)));
const call=(label,c,f,args=[],auth=true)=>record(label,()=>send(visitor,c,f,args,auth));
const receive=async channel=>(await once(channel,"message",{signal:AbortSignal.timeout(300000)}))[0];
if(process.send){
 const borrower=process.argv[2];assert(StrKey.isValidEd25519PublicKey(borrower)&&borrower!==me);
 const {wasm:w,backstop}=deployment;
 assert.equal(await codeOf(backstop),w.demo_backstop);
 const feed=await deploy("feed",w.demo_feed,[addr(me)]);
 const token=(label,name)=>deploy(label,w.share_token,[addr(me),nativeToScVal(name),nativeToScVal(name),nativeToScVal(0n,{type:"u64"})]);
 const usd=await token("cash","tUSD"),stock=await token("collateral","tXLM");
 const pool=await deploy("pool",w.blend_pool_v2,[addr(me),nativeToScVal("Independent test pool"),addr(feed),u(1000000),u(4),i(0),addr(backstop),addr(backstop)]);
 for(const [j,a] of [stock,usd].entries()){
   await call("price"+j,feed,"set_price",[xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"),addr(a)]),i(unit)]);
   await call("queue"+j,pool,"queue_set_reserve",[addr(a),reserve(j,j?0:8000000,j?10000000:0)]);
   await call("reserve"+j,pool,"set_reserve",[addr(a)],false);
 }
 await call("open",pool,"set_status",[u(0)]);
 await call("mint_cash",usd,"mint",[addr(me),i(500n*unit)]);
 await call("fund",pool,"submit",submit(me,usd,0,500n*unit));
 await call("mint_stock",stock,"mint",[addr(borrower),i(200n*unit)]);
 await call("interest",usd,"mint",[addr(borrower),i(unit)]);
 // A functioning Blend instance exists before the gate is deployed.
 process.send({stage:"ready",pool,usd,stock,feed,operator:me});
 assert.equal(await receive(process),"install");
 await record("upload",()=>transact(visitor,"upload",Operation.uploadContractWasm({wasm}),false));
 const gate=await deploy("gate",digest,[addr(pool),addr(me),addr(borrower),addr(usd),i(limit)]);
 assert.equal(await codeOf(gate),digest);
 await call("before",gate,"inspect",[],false);
 await call("nominate",pool,"propose_admin",[addr(gate)]);
 await call("pending",gate,"inspect",[],false);
 await call("activate",gate,"activate");
 process.send({stage:"active",gate});
 assert.equal(await receive(process),"return");
 await call("return",gate,"hand_back");
 await call("accept",pool,"accept_admin");
 await call("restored",gate,"inspect",[],false);
 await call("reopen",pool,"set_status",[u(0)]);
 process.send({stage:"released"});
 assert.equal(await receive(process),"stop");
 await call("close",pool,"set_status",[u(4)]);
 await call("final",gate,"inspect",[],false);
 process.send({stage:"closed"});
 process.disconnect();
}else{
 console.log(filename);
 const operator=fork(new URL(import.meta.url),[me],{env:{PATH:process.env.PATH},execArgv:[]});
 process.once("exit",()=>operator.kill());
 const until=stage=>new Promise((resolve,reject)=>{
   function done(m){
     if(m.step)run.steps.push(m.step);
     if(m.stage===stage){operator.off("message",done);operator.off("exit",fail);resolve(m)}
   }
   function fail(){reject(Error("Operator stopped at "+stage))}
   operator.on("message",done);operator.once("exit",fail);
 });
 try {
   const {operator:owner,pool,feed,stock,usd}=await until("ready");
   assert.notEqual(owner,me);
   Object.assign(run,{operator:owner,borrower:me,pool,feed,stock,usd});await persist();
   await call("post",pool,"submit",submit(me,stock,2,200n*unit));
   const direct=label=>call(label,pool,"submit",submit(me,usd,4,unit));
   await direct("direct_before");
   operator.send("install");
   const {gate}=await until("active");
   run.gate=gate;await persist();
   await call("blocked",gate,"probe",[],false);
   const draw=(label,n)=>call(label,gate,"draw",[i(n)]);
   assert.equal(await draw("excess",limit+1n),0n);
   assert.equal(await draw("paid",limit),limit);
   assert.equal(await draw("repeat",limit),0n);
   await call("relocked",gate,"probe",[],false);
   operator.send("return");
   await until("released");
   assert.equal(await draw("retired",unit),0n);
   await direct("direct_after");
   await call("repay",pool,"submit",submit(me,usd,5,limit+3n*unit));
   operator.send("stop");
   await until("closed");
   await persist();
   console.log("Complete",run.steps.length,filename);
 }finally{operator.kill()}
}
