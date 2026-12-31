// Frozen-by-default testnet pool. The stage itself checks the Stellar testnet network ID.
import {tick} from "./src/credit-tick.ts";
import {authentic} from "./src/verify-report.ts";
import {readFile,writeFile} from "node:fs/promises";
import {randomBytes,createHash} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
import {Address,Operation,Networks,nativeToScVal,xdr} from "@stellar/stellar-sdk";
import deployment from "../deployments/testnet.json" with {type:"json"};
import {newVisitor,send,create,transact,server,patiently,UNIT} from "./src/stage.ts";

const adverse=process.argv.includes("--adverse");
const wasm=await readFile(adverse?"../target/adverse/pool_policy.wasm":"../target/wasm32v1-none/release/pool_policy.wasm");
const digest = createHash('sha256').update(wasm).digest('hex');
assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET);
import {fork} from "node:child_process";
import {once} from "node:events";
function witness(){
 const worker=fork(new URL("./policy-witness.mjs",import.meta.url),[],{env:{PATH:process.env.PATH},execArgv:[]});
 const receive=async()=>{
   const [answer]=await once(worker,"message",{signal:AbortSignal.timeout(25000)});
   assert(!answer.error,answer.error);
   return answer;
 };
 process.once("exit",()=>worker.kill());
 return {worker,ready:receive(),async sign(stage,report){
   const res=receive();worker.send({stage,report});
   return (await res).sig;
 }};
}
const a=witness(),b=witness();
try{
const keys=await Promise.all([a.ready,b.ready]).then(k=>k.map(x=>x.pub));
const actor = await newVisitor();
const address = a => new Address(a).toScVal();
const who = address(actor.address);

const run={network:"testnet",account:actor.address,digest,steps:[],keys,rounds:[],};
const file=(adverse?"../target/adverse/run-":"../target/policy-")+actor.address+".json";
console.log(file);
async function step(label, submit) {
  const started = Date.now();
  const {hash, value} = await patiently(submit);
  const confirmed = Date.now();
  const tx = await patiently(async () => {
    const t = await server.getTransaction(hash);
    assert.equal(t.status, 'SUCCESS');
    return t;
  });
  const preimage = new xdr.InvokeHostFunctionSuccessPreImage({
    returnValue: tx.returnValue, events: tx.events.contractEventsXdr.flat()
  }).toXDR('base64');
  const entry = {label, hash, ledger: tx.ledger, time: Number(tx.createdAt), started, confirmed, preimage};
  run.steps.push(entry);
  console.log(label, entry.time, entry.ledger, hash, value?.result??value?.pool??String(value),value?.after?.toString()??"");
  await writeFile(file, JSON.stringify(run, null, 2) + '\n');
  return value;
}

await step('upload', () => transact(actor, 'upload', Operation.uploadContractWasm({wasm}), false));

const h=deployment.wasm;
const code=key=>Buffer.from(h[key],"hex");
const parts=xdr.ScVal.scvMap(Object.entries({
  backstop:address(deployment.backstop),dollar:code("share_token"),east:Buffer.from(keys[0],"hex"),feed:code("demo_feed"),
  oracle:code("splitproof_oracle"),owner:who,pool:code("blend_pool_v2"),
  registry:code("share_registry"),west:Buffer.from(keys[1],"hex")
}).map(([k,v])=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:nativeToScVal(v)})));
const stage=await step("stage",()=>create(actor,digest,[parts],randomBytes(32)));
const i128=v=>nativeToScVal(v,{type:"i128"});
const amount=n=>i128(BigInt(Math.round(n*UNIT)));
const flag=v=>nativeToScVal(v);
async function round(slots){
 // Each retry starts over. Never mix votes from different observations.
 for(let attempt=1;;attempt++){
   try{return await observeRound(slots)}
   catch(err){
     if(attempt>=4)throw err;
     console.warn("Fresh observation required. Discarding round",attempt);
     await sleep(5000);
   }
 }
}
async function observeRound(slots){
 const answer=await fetch("https://splitproof.cc/api/markets?credit=SPY",{redirect:"error",signal:AbortSignal.timeout(20000)});
 assert(answer.ok);
 const {report,proof}=await answer.json();
 assert(await authentic(report));
 const {fields:[at,time,share,bid,count,qty,out],hash}=await tick(report);
 console.log("quote",at.toString(),qty.toString(),out.toString());
 assert(out*9n>=40n*BigInt(UNIT)&&out*9n<50n*BigInt(UNIT),"Demo requires a cap between 4 and 5 dollars.");
 const checked=await Promise.allSettled(slots.map(slot=>slot===0?proof:(slot===1?a:b).sign(stage,report)));
 const sigs=checked.map(v=>{if(v.status==="rejected")throw v.reason;return v.value});
 const votes=slots.map((slot,i)=>({slot,sig:sigs[i]}));
 run.rounds.push({report,proof,votes});
 const q=xdr.ScVal.scvMap(Object.entries({at,bid,count,digest:hash,out,qty,share,time}).map(([k,v])=>new xdr.ScMapEntry({
    key:xdr.ScVal.scvSymbol(k),val:k==="digest"?nativeToScVal(v):i128(v)})));
 const args=votes.map(({slot,sig})=>nativeToScVal({sig:Buffer.from(sig,"base64"),slot},{type:{sig:["symbol","bytes"],slot:["symbol","u32"]}}));
 await sleep(Math.max(0,Number(at)*1000+6200-Date.now()));
 return {q,args,out,at:Number(at),sig:nativeToScVal(Buffer.from(proof,"base64"))};
}
const call=(label,method,args=[],auth=true)=>step(label,()=>send(actor,stage,method,args,auth));
const certify=async(label,round,votes,result)=>{
 const reply=await call(label,"attest",[round.q,xdr.ScVal.scvVec(votes)],false);
 assert.equal(reply,result);
};
const draw=async(label,vault,n,result)=>{
 const extra=adverse?[nativeToScVal(label==="large"?600:500,{type:"u32"})]:[];
 const r=await call(label,"draw",[who,flag(vault),amount(n),...extra]);
 assert.equal(r.result,result);
 assert.equal(r.status,4);
};
const probe=async label=>assert.deepEqual(await call(label,"probe",[],false),[1206,1206,1206,1204]);
const first=await round([0]);
await call("open","open",[who,first.q,first.sig]);
await probe("direct");
await certify("one",first,first.args,"NoQuorum");
await certify("duplicate",first,[...first.args,...first.args],"NoQuorum");
await draw("no_quorum",false,1,"NoQuorum");
const second=await round([0,1]);
await certify("approve",second,second.args,"Accepted");
// Use one identical request between the two caps. Favor $4 when it straddles them.
const low=second.out*9400n/10000n*9n/10n, high=second.out*9500n/10000n*9n/10n;
const size=!adverse||low<40000000n&&high>=40000000n?4:Number((low+high)/2n)/UNIT;
console.log("request",size);
await draw("large",false,adverse?size:35,"ExitLimit");
await draw("wallet",false,size,"Lent");
await draw("aggregate",true,1,"ExitLimit");
await probe("after_draw");
await certify("replay",second,second.args,"Replay");
await sleep(Math.max(0,second.at*1000+67000-Date.now()));
await draw("expired",true,1,"Expired");
await call("return_wallet","repay",[who,flag(false),amount(size)]);
const third=await round([1,2]);
await certify("refresh",third,third.args,"Accepted");
await draw("recovered",true,1,"Lent");
await call("return_vault","repay",[who,flag(true),amount(1)]);
await probe("final");
console.log("Complete",file);
}finally{a.worker.kill();b.worker.kill()}
