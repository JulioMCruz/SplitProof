import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {replayPolicy,type PolicyRun} from "./policy-receipts.ts";
const run=JSON.parse(readFileSync(new URL("../public/pool-policy.json",import.meta.url),"utf8")) as PolicyRun;


test("pool-wide ceiling, admin gate, quorum and recovery",async()=>{
 const {rows}=await replayPolicy(run);
 assert.equal(rows[7].limit,4.3332508);
 assert.equal(rows[10].age,69);
 assert.deepEqual(rows.map(r=>r.result),["Closed","NoQuorum","NoQuorum","NoQuorum","Accepted",
   "ExitLimit","Lent","ExitLimit","Closed","Replay","Expired","Repaid","Accepted","Lent","Repaid","Closed"]);
});
test("reject changed keys, signatures, votes, quotes, expiry and transfer records",async()=>{
 const changes:((r:PolicyRun)=>void)[]=[
   r=>r.keys.reverse(), r=>r.keys[0]=r.keys[1], r=>r.rounds[2].votes.pop(),
   r=>r.rounds[2].votes[1].slot=1,r=>r.rounds[2].votes[0].sig=r.rounds[1].votes[1].sig,
   r=>r.rounds[1].report.sales[1].out="49.0000000",r=>r.steps[13].time-=16,
   r=>r.steps[10].preimage=r.steps[8].preimage,r=>r.steps[9].preimage=r.steps[16].preimage,
   r=>r.steps[11].hash=r.steps[3].hash
 ];
 for(const change of changes){
   const copy=structuredClone(run);
   change(copy);
   await assert.rejects(replayPolicy(copy));
 }
});
