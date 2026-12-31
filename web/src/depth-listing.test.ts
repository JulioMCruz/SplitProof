import {test} from "node:test";
import assert from "node:assert/strict";
import {SplitProof} from "../../sdk/src/index.ts";
import {scenario} from "../../sdk/src/depth.ts";
import {decimal,units} from "./exit-model.ts";
import signed from "../public/depth.json" with {type:"json"};
import {listing,minimumDepth} from "./depth-listing.ts";

const screen=await SplitProof.replayDepth(signed,"3.50");
const spy=screen.rows.find(r=>r.symbol==="SPY")!;

test("a pass on the primary market does not establish backup capacity",()=>{
  const plan=listing(spy,"3.50");
  assert.equal(spy.base.decision,"PASS");
  assert.equal(plan.decision,"REJECT");
  assert.equal(plan.minimum,"4.0935673");
  assert.equal(plan.limit,"0.3588253");
  assert.equal(plan.base.uncovered,"0.0000000");
  assert.equal(plan.stress.uncovered,"3.1411747");
  assert.equal(plan.stress.additional,"3.6738885");
  assert.equal(screen.rows.filter(row=>listing(row,"3.50").decision==="PASS").length,0);
});

test("at the exact backup cap the listing clears, one unit higher it fails",async()=>{
  const limit=listing(spy,"3.50").limit!;
  for(const extra of [0n,1n]){
    const amount=decimal(units(limit)+extra);
    const {rows}=await SplitProof.replayDepth(signed,amount);
    const plan=listing(rows.find(r=>r.symbol==="SPY")!,amount);
    assert.equal(plan.decision,extra===0n?"PASS":"REJECT");
    assert.equal(plan.stress.uncovered,decimal(extra));
  }
});

test("two empty books block the full request, a missing or disputed witness leaves it unknown",()=>{
  const noRoutes=screen.rows.find(row=>!row.sdf!.routes.length&&!row.lobstr!.routes.length)!;
  const empty=listing(noRoutes,"3.50");
  assert.equal(empty.decision,"REJECT");
  assert.equal(empty.limit,"0.0000000");
  assert.equal(empty.base.uncovered,"3.5000000");
  assert.equal(empty.base.additional,null);
  const lost=listing(screen.rows.find(row=>row.symbol==="AAPL")!,"3.50");
  assert.equal(lost.stress.noRoute,true);
  assert.equal(lost.stress.uncovered,"3.5000000");
  assert.equal(lost.limit,"0.0000000");
  for(const row of [screen.rows.find(row=>row.symbol==="QQQ")!,
    scenario({...spy,sdf:null},units("3.50"),screen.report.completed),
    scenario(spy,units("3.50"),screen.report.completed+60)]){
    const plan=listing(row,"3.50");
    assert.equal(plan.decision,"HOLD");
    assert.equal(plan.limit,null);
    assert.equal(plan.base.uncovered,null);
    assert.equal(plan.stress.additional,null);
  }
});

test("inverse quote is the smallest sufficient one under both SDK floors",()=>{
  for(const amount of ["0.0000001","0.3588253","1","3.50","3.9355749","7","35"]){
    const q=units(minimumDepth(amount)!);
    const verdict=(size:bigint)=>{
      const routes=[{out:decimal(size),via:["XLM"]}];
      return scenario({...spy,sdf:{...spy.sdf!,routes},lobstr:{...spy.lobstr!,routes}},
        units(amount),screen.report.completed).base.decision;
    };
    assert.equal(verdict(q),"PASS");
    assert.equal(verdict(q-1n),"REJECT");
  }
  assert.equal(minimumDepth("35.0000001"),null);
  for(const invalid of ["", "0", "3.50000001","-2","0.0000000"])assert.throws(()=>minimumDepth(invalid));
});
