import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {replayExit,type ExitRun} from "./exit-receipts.ts";
const run=JSON.parse(readFileSync(new URL("../public/exit-loan.json",import.meta.url),"utf8")) as ExitRun;

test("same pool and collateral, protected debt respects the limit and repayment remains possible",async()=>{
 const a=await replayExit(run);
 assert.equal(a.cap,4.3307078);
 assert.deepEqual(a.rows.slice(1).map(r=>r.result),["Lent","ExitLimit","Lent","ExitLimit","Expired","Repaid","Repaid"]);
 assert.equal(a.rows[2].debt,0);
 assert.equal(a.rows[3].amount,4);
 assert(a.rows[6].debt<0.000002);
});
test("neither signature can be removed or a route substituted",async()=>{
 const bad=structuredClone(run);
 bad.report.sales[1].out="50.0000000";
 await assert.rejects(replayExit(bad));
 await assert.rejects(replayExit({...run,proof:""}));
 await assert.rejects(replayExit({...run,report:{...run.report,signature:""}}));
});
test("rejects swapped decisions, duplicate receipts and falsified times",async()=>{
 const copy=()=>structuredClone(run);
 const a=copy();a.steps[5].preimage=a.steps[4].preimage;
 const b=copy();b.steps[8].hash=b.steps[7].hash;
 const c=copy();c.steps[8].time=c.report.started+59;
 const d=copy();d.network="public";
 for(const r of [a,b,c,d])await assert.rejects(replayExit(r));
});
