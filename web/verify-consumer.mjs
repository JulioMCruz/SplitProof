import assert from "node:assert/strict";
import {Address,Networks,scValToNative,TransactionBuilder} from "@stellar/stellar-sdk";
import run from "./public/consumer.json" with {type:"json"};
import {codeOf,server,read,patiently} from "./src/stage.ts";
import {LIVE,REGISTRY,STOCKS} from "./src/stocks.ts";
import early from "./src/early-run.json" with {type:"json"};
const oracle=run.steps[1].value,consumer=run.steps[4].value;
assert.equal(run.network,"testnet");
assert.equal(run.asset,STOCKS.find(s=>s.symbol==="SPY").stellar);
assert.equal(run.oracleHash,early.oracleDigest);
assert.equal(run.router,LIVE.router);assert.equal(run.registry,REGISTRY);
assert.deepEqual(run.steps.map(s=>s.label),["upload","oracle","list","schedule","consumer","before","after"]);
assert.equal(new Set([...run.steps.map(s=>s.hash),run.pricePost]).size,8);
assert.equal((await server.getNetwork()).passphrase,Networks.TESTNET);
assert.equal(await codeOf(oracle),run.oracleHash);
assert.equal(await codeOf(consumer),run.consumerHash);
assert.deepEqual(await read(consumer,"pair",[]),[oracle,run.asset]);
assert.equal(await read(oracle,"feed",[]),run.router);
const address=id=>Address.fromScAddress(id).toString();
const tx=hash=>patiently(async()=>{const a=await server.getTransaction(hash);assert.equal(a.status,"SUCCESS");return a});
for(const [index,s] of run.steps.entries()){
 const a=await tx(s.hash);
 assert.equal(a.ledger,s.ledger);assert.equal(String(a.createdAt),String(s.time));
 const v=scValToNative(a.returnValue);
 if(index===0)assert.equal(Buffer.from(v).toString("hex"),run.consumerHash);
 else if(index===1||index===4)assert.equal(v,s.value);
 else{
   const tx=TransactionBuilder.fromXDR(a.envelopeXdr.toXDR("base64"),Networks.TESTNET);
   assert.equal(tx.source,run.account);
   assert.equal(tx.operations.length,1);
   const call=tx.operations[0].func.invokeContract;
   assert.equal(address(call.contractAddress),index<4?oracle:consumer);
   assert.equal(call.functionName.toString(),index===2?"list":index===3?"set_schedule":"check");
   if(index<4)assert.equal(scValToNative(call.args[0]),run.asset);
   else assert.deepEqual(v.map(String),s.value);
 }
}
const post=await tx(run.pricePost);
assert(post.ledger>run.steps[5].ledger&&post.ledger<run.steps[6].ledger);
assert(post.events.contractEventsXdr.flat().some(e=>e.contractId&&Address.contract(e.contractId.value).toString()===LIVE.feed&&
 e.body.v0.topics.map(t=>scValToNative(t)).join("/")==="posted/SPY"));
assert.equal(run.steps[5].value[0],"Expired");assert.equal(run.steps[6].value[0],"Observed");
console.log("Verified on testnet: 7 steps + SPY price post, both WASM hashes, pinned consumer pair.",run.steps[6].time-run.steps[5].time,"seconds.");
