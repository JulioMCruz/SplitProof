import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {checkCycle,requestOutcome,type Cycle} from "./quote-cycle.ts";
import {stressBook} from "./qqq-book.ts";
import book from "./qqq-book.json" with {type:"json"};
import {quote} from "./pool-quote.ts";

const archived=()=>JSON.parse(readFileSync(new URL("../public/qqq-cycle.json",import.meta.url),"utf8")) as Cycle;

test("archived production signatures, same share count, expiry and recovery",async()=>{
  const {steps,observedGap,publicationGap}=await checkCycle(archived());
  assert.equal(steps[0].q.availableCents,"3882332");
  assert.equal(steps[1].q.availableCents,null);
  assert.deepEqual(steps.map(s=>requestOutcome(s.q,35000).state),["within","hold","within"]);
  assert.deepEqual(steps.map(s=>requestOutcome(s.q,50000).state),["above","hold","above"]);
  assert(observedGap>0 && publicationGap>0);
  assert.throws(()=>requestOutcome(steps[0].q,-1));
});
test("an expired signed estimate cannot be reused as a current reading",async()=>{
  const {steps}=await checkCycle(archived());
  const first=steps[0], count=BigInt(archived().count.count);
  const origin={now:count,next:count,effectiveAt:0};
  const stale=quote({symbol:"QQQ",observed:first.q.observed,origin,copy:{...origin,checkedAt:first.q.reading.checkedAt!},
    price:BigInt(first.q.priceUnits!),priceAt:first.q.priceAt},first.q.inputs,first.q.expiresAt!,300);
  assert.equal(stale.state,"hold");
  assert.equal(stale.availableCents,null);
});
test("reject a modified amount, an altered price, a different count or missing evidence",async()=>{
  for(const edit of [
    (d:Cycle)=>{d.reports[1].availableCents="1"},
    (d:Cycle)=>{d.prices[1].price+=10},
    (d:Cycle)=>{d.count.count="1000000000000000000"},
    (d:Cycle)=>{d.reports.reverse()},
    (d:Cycle)=>{d.reports.pop()},
    (d:Cycle)=>{d.prices[0].tx=d.prices[1].tx},
  ]){
    const a=archived();edit(a);
    await assert.rejects(checkCycle(a));
  }
});
test("ten balances reconcile to pool borrow shares with two different stress outcomes",()=>{
  for(const [size,fits,flipped] of [[35000,1,4],[50000,0,5]]){
    const r=stressBook(size);
    assert.deepEqual([r.fits,r.flipped,r.positions,r.staleFits],[fits,flipped,10,5]);
    assert.equal(r.rows.filter(x=>x.flipped).length,flipped);
    assert.equal(r.rows[0].fits,size===35000);
  }
  assert.throws(()=>stressBook(35000,{...book,balances:book.balances.slice(1)}));
  assert.throws(()=>stressBook(0));
  assert(book.balances.every(row=>Object.keys(row).sort().join(",")==="borrowShares,collateralUnits"));
});
