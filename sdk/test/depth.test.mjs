import test from "node:test";
import assert from "node:assert/strict";
import {scenario} from "../dist/depth.js";
import {routeQuery,cashIssuer} from "../dist/exit-model.js";
import {SplitProof} from "../dist/index.js";

const hop="AAA:"+cashIssuer;
const path=(out,...via)=>({out,via});
function sample(){
  const book=host=>({host,ledger:67000000,at:500,date:500,amount:"0.5000000",symbol:"SPY",
    routes:[path("4.60",hop),path("4.50",hop,"XLM"),path("0.40","XLM")]});
  return {at:500,symbol:"SPY",sdf:book("horizon.stellar.org"),lobstr:book("horizon.stellar.lobstr.co"),
    count:{now:"1000000000000000000",next:"1000000000000000000",effective:0},ref:{bid:"100",share:"100",at:500,halted:false}};
}
test("asset length selects the Horizon wire type",()=>{
  assert.match(routeQuery("GOOGL","1"),/alphanum12/);
  assert.match(routeQuery("SPY","1"),/alphanum4/);
});
test("take lower shared proceeds and lose every branch of the first market",()=>{
  const s=sample();
  s.lobstr.routes[0].out="4.59";
  const {base,stress,removed}=scenario(s,35000000n,500);
  assert.equal(base.quote.out,"4.5900000");assert.equal(base.limit,"3.9244500");
  assert.equal(base.decision,"PASS");assert.equal(removed,hop);
  assert.equal(stress.limit,"0.3420000");assert.equal(stress.decision,"REJECT");
  assert.equal(scenario(s,39244500n,500).base.decision,"PASS");
  assert.equal(scenario(s,39244501n,500).base.decision,"REJECT");
});
test("different issuers, mismatched amounts, duplicate hosts, timeouts and skew never permit credit",()=>{
  for(const edit of [s=>s.sdf=null,s=>s.sdf.ledger+=3,s=>s.sdf.date-=15,s=>s.sdf.host=s.lobstr.host,
    s=>s.sdf.amount="0.4000000",s=>s.ref.halted=true,s=>s.sdf.routes=[],s=>s.sdf.routes.push(s.sdf.routes[0]),
    s=>s.sdf.routes=[path("4.60","AAA:G"+"B".repeat(55))],s=>s.sdf.routes=[path("4.80",hop)]]){
    const s=sample();edit(s);assert.equal(scenario(s,1n,500).base.decision,"HOLD");
  }
  assert.equal(scenario(sample(),1n,560).base.decision,"HOLD");
});
test("two empty books reject, one empty book holds and a one-sided top quote earns no credit",()=>{
  const s=sample();s.lobstr.routes=[];s.sdf.routes=[];
  assert.equal(scenario(s,1n,500).base.decision,"REJECT");
  s.sdf.routes=[path("100.00")];assert.equal(scenario(s,1n,500).base.decision,"HOLD");
  s.lobstr.routes=[path("0.50","XLM")];s.sdf.routes.push(path("0.50","XLM"));
  const r=scenario(s,35000000n,500);assert.equal(r.base.decision,"REJECT");assert.equal(r.stress.decision,"HOLD");
});
test("signed screen required and requested credit must be exact",async()=>{
  await assert.rejects(SplitProof.replayDepth({},"3.50"),/Invalid depth report/);
  for(const usd of ["0","-1","1e2","1.00000001"])await assert.rejects(SplitProof.replayDepth({},usd),/Invalid loan/);
});
