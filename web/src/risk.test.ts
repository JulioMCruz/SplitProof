import test from "node:test";
import assert from "node:assert/strict";
import { now } from "./pool-quote.ts";
import { risk } from "./risk.ts";

const request=(query="asset=QQQ")=>new Request("https://splitproof.cc/api/risk?"+query);
const count={now:10n**18n,next:10n**18n,effectiveAt:0};
function data(age=1){
  const t=now();
  return {symbol:"QQQ",origin:count,copy:{...count,checkedAt:t},price:6000000000n,priceAt:t-age,observed:t};
}
test("risk report binds reference inputs and distinguishes two external snapshots",async()=>{
  const res=await risk(request(),async()=>data());
  const r=await res.json();
  assert.equal(res.status,200);
  assert.equal(r.state,"estimate");
  assert.equal(r.availableCents,"320000");
  assert.equal(r.comparison.requestedCents,"200000");
  assert.equal(r.maxPriceAgeSeconds,300);
  assert.equal(r.poolCalled,false);
  assert.equal(r.marketSnapshot.external.positions,10);
  assert.notEqual(r.marketSnapshot.external.usdAsOf,r.marketSnapshot.external.positionsAsOf);
  assert.equal(r.marketSnapshot.stellarMainnet.asset.symbol,"QQQ");
});
test("the 300 second boundary withholds a matching observation",async()=>{
  const r=await (await risk(request(),async()=>data(300))).json();
  assert.equal(r.state,"hold");
  assert.equal(r.availableCents,null);
  assert.equal(r.comparison.state,"hold");
});
test("read failures cannot expose internal errors or produce credit",async()=>{
  const res=await risk(request(),async()=>{throw Error("internal")});
  assert.equal(res.status,503);
  const r=await res.json();
  assert.equal(r.state,"hold");
  assert.equal(r.availableCents,null);
  assert.doesNotMatch(r.reason,/internal/);
});
test("reject unknown, repeated and override parameters before reading",async()=>{
  let calls=0;
  for(const query of ["","asset=X","asset=QQQ&asset=SPY","asset=QQQ&age=86400"]){
    assert.equal((await risk(request(query),async()=>{calls++;return data()})).status,400);
  }
  assert.equal(calls,0);
});
test("mismatched ticker never receives another asset's estimate",async()=>{
  const res=await risk(request("asset=NVDA"),async()=>data());
  assert.equal(res.status,503);
  assert.equal((await res.json()).state,"hold");
});
