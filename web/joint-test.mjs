// Frozen-by-default testnet pool. The stage itself checks the Stellar testnet network ID.
import {authentic} from "./src/verify-report.ts";
import {readFile,writeFile} from "node:fs/promises";
import {randomBytes,createHash} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
import {Address,Operation,Networks,nativeToScVal,xdr} from "@stellar/stellar-sdk";
import deployment from "../deployments/testnet.json" with {type:"json"};
import {newVisitor,send,create,transact,server,patiently} from "./src/stage.ts";

import {jointTick} from "./src/joint-tick.ts";
const wasm=await readFile("../target/joint/pool_policy.wasm");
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
   const res=receive();worker.send({stage,report,joint:true});
   return (await res).sig;
 }};
}
const a=witness(),b=witness();
try{
const keys=await Promise.all([a.ready,b.ready]).then(k=>k.map(x=>x.pub));
const actor = await patiently(newVisitor);
const peer = await patiently(newVisitor);
const address = a => new Address(a).toScVal();
const who = address(actor.address);

const run={network:"testnet",account:actor.address,peer:peer.address,digest,steps:[],keys,rounds:[],};
const file="../target/joint/run-"+actor.address+".json";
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
  console.log(label, entry.time, entry.ledger, hash, value?.draw?.result??value?.result??value?.pool??String(value),value?.draw?.after?.toString()??"");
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

const bool=v=>nativeToScVal(v);
const map=values=>xdr.ScVal.scvMap(Object.entries(values).map(([k,val])=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val})));
const call=(label,user,method,args=[],auth=true)=>step(label,()=>send(user,stage,method,args,auth));
const loan=35_000_000n;
async function observe(open=false){
 const res=await fetch("https://splitproof.cc/api/markets?credit=SPY",{redirect:"error",signal:AbortSignal.timeout(18000)});
 assert(res.ok);
 const {report,proof}=await res.json();
 assert(await authentic(report));
 const {fields:[at,time,share,bid,count,qty,out],hash,extra:[first,both,total,combined]}=await jointTick(report);
 const cap=combined*9500n/10000n*9n/10n;
 assert(out*9500n/10000n*9n/10n>=loan && cap>loan+1_000_000n && cap<2n*loan,"Outside demonstration range");
 const votes=[{slot:0,sig:proof}];
 if(!open){
   const responses=await Promise.allSettled([a.sign(stage,report),b.sign(stage,report)]);
   for(const r of responses){
     if(r.status!=="fulfilled")throw r.reason;
     votes.push({slot:votes.length,sig:r.value});
   }
 }
 const single=map({at:i128(at),bid:i128(bid),count:i128(count),digest:nativeToScVal(hash),out:i128(out),qty:i128(qty),share:i128(share),time:i128(time)});
 const p=map({both_at:i128(both),first_at:i128(first),out:i128(combined),qty:i128(total),single});
 const signatures=votes.map(({slot,sig})=>map({sig:nativeToScVal(Buffer.from(sig,"base64")),slot:nativeToScVal(slot,{type:"u32"})}));
 await sleep(Math.max(0,Number(both>first?both:first)*1000+5600-Date.now()));
 assert(Date.now()-Number(at)*1000<20000);
 console.log("Round",at,out,combined,cap);
 run.rounds.push({report,proof,votes});
 return {single,p,signatures,at:Number(at),proof:nativeToScVal(Buffer.from(proof,"base64"))};
}
async function round(open=false){
 for(let i=0;;i++){
   try{return await observe(open)}catch(e){
     if(i===4)throw e;
     console.warn("Discarding incomplete observation",e.message.slice(0,90));await sleep(2500);
   }
 }
}
const draw=async(label,user,t,n,result,fit=false,sigs=t.signatures)=>{
 const r=await call(label,user,"joint_draw",[address(user.address),i128(n),bool(fit),t.p,xdr.ScVal.scvVec(sigs)]);
 console.log(label,r.draw.result,r.draw.amount,r.draw.before,r.draw.after,r.available,r.rate);
 assert.equal(r.draw.result,result);
 return r;
};
const probe=async label=>assert.deepEqual(await call(label,actor,"probe",[],false),[1206,1206,1206,1204]);
const repay=(label,user,n)=>call(label,user,"repay",[address(user.address),bool(false),i128(n)]);
const first=await round(true);
await call("open",actor,"open",[who,first.single,first.proof]);
await call("invite",actor,"invite",[who,address(peer.address)]);
await call("join",peer,"join",[address(peer.address)]);
await probe("closed");
const t=await round();
await draw("duplicate",actor,t,loan,"NoQuorum",false,[t.signatures[0],t.signatures[1],t.signatures[1]]);
await draw("first",actor,t,loan,"Lent");
const denied=await draw("second",peer,t,loan,"SharedLimit");
await draw("over",peer,t,denied.available+1n,"SharedLimit");
const fit=await draw("fit",peer,t,loan,"Lent",true);
assert(fit.draw.amount>0n&&fit.draw.amount===fit.available);
await probe("locked");
await sleep(Math.max(0,t.at*1000+66000-Date.now()));
await draw("expired",peer,t,1n,"Expired");
await repay("repay_b",peer,fit.draw.amount);
await repay("repay_a",actor,loan);
const next=await round();
await draw("recovered",peer,next,loan,"Lent");
await repay("return",peer,loan);
await probe("final");
console.log("Complete",file);
}finally{a.worker.kill();b.worker.kill()}
