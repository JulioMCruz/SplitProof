import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {SplitProof,type DepthReport} from "../../sdk/src/index.ts";

const report=JSON.parse(readFileSync(new URL("../public/depth.json",import.meta.url),"utf8")) as DepthReport;
test("signed 47-asset capture reproduces the decision distribution and first-market loss",async()=>{
 for(const amount of ["1.00","3.50","7.00","35.00"]){
  const {rows,mode}=await SplitProof.replayDepth(report,amount);
  assert.equal(mode,"replay");
  assert.equal(rows.length,47);
  assert(rows.every(r=>r.sdf&&r.lobstr));
  const totals=(key:"base"|"stress")=>["PASS","REJECT","HOLD"].map(d=>rows.filter(r=>r[key].decision===d).length);
  assert.deepEqual(totals("base"),Number(amount)<4?[1,36,10]:[0,37,10]);
  assert.deepEqual(totals("stress"),[0,37,10]);
  const spy=rows.find(r=>r.symbol==="SPY")!;
  assert.equal(spy.base.limit,"3.9355749");
  assert.equal(spy.stress.limit,"0.3588253");
  assert.deepEqual(spy.stress.quote?.via,["XLM"]);
  assert.match(spy.removed!,/^LIBRE:/);
  assert.equal(rows.find(r=>r.symbol==="QQQ")!.base.decision,"HOLD");
 }
});
test("tampering with a source, quote or coverage voids the report",async()=>{
 for(const field of ["host","amount","coverage"]){
  const modified=structuredClone(report);
  if(field==="coverage")modified.rows.pop();
  if(field==="host")modified.rows[0].lobstr!.host="horizon.stellar.org";
  if(field==="amount")modified.rows[0].sdf!.routes[0].out="50.0000000";
  await assert.rejects(SplitProof.replayDepth(modified,"3.50"));
 }
});
