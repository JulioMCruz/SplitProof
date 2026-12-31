import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {jointTick} from "./joint-tick.ts";
import {replayJoint,type JointRun} from "./joint-receipts.ts";

const run=JSON.parse(readFileSync(new URL("../public/pool-joint.json",import.meta.url),"utf8")) as JointRun;
test("two funded accounts and the smallest loan increment",async()=>{
 const {rows,comparison,residual}=await replayJoint(run);
 assert.deepEqual(comparison.splitDecisions,["PASS","PASS"]);
 assert.equal(comparison.combinedUSDC,"4.8969057");
 assert.equal(comparison.sharedLimit,"4.1868543");
 assert.deepEqual(rows.map(r=>r.result),["NoQuorum","Lent","SharedLimit","SharedLimit","Lent","Expired","Lent"]);
 assert.equal(rows[2].before,35000001n);
 assert.equal(rows[3].requested,6868543n);
 assert.equal(rows[4].amount,6868542n);
 assert.equal(rows[4].after,41868543n);
 assert.equal(rows[5].age,69);
 assert.equal(run.steps[15].time-run.steps[12].time,20);
 assert.equal(residual,4n);
});

test("joint verification fails closed on mismatched accounts, witnesses, ledger events and timing",async()=>{
 const changes:((r:JointRun)=>void)[]=[
   r=>r.peer=r.account, r=>r.keys.reverse(), r=>r.keys[1]=r.keys[0],
   r=>r.rounds[1].votes.pop(), r=>r.rounds[1].votes[2].sig=r.rounds[2].votes[2].sig,
   r=>r.rounds[1].report.sales[1].out="5.0000000",r=>r.rounds[2].proof=r.rounds[1].proof,
   r=>r.steps[7].preimage=r.steps[10].preimage,r=>r.steps[9].preimage=r.steps[8].preimage,
   r=>r.steps[12].time-=10,r=>r.steps[13].preimage=r.steps[14].preimage,
   r=>r.steps[10].hash=r.steps[9].hash, r=>r.steps.splice(11,1),
 ];
 for(const change of changes){
   const copy=structuredClone(run);
   change(copy);
   await assert.rejects(replayJoint(copy));
 }
});
test("double quantity, route and skew checked before signing",async()=>{
 const report=structuredClone(run.rounds[1].report);
 const both=(await jointTick(report)).both;
 await assert.rejects(jointTick({...report,pair:{...both,units:"0.1376989"}}));
 await assert.rejects(jointTick({...report,pair:{...both,state:"no-route",out:null}}));
 await assert.rejects(jointTick({...report,completed:both.at+4,pair:{...both,at:both.at+4}}));
});
