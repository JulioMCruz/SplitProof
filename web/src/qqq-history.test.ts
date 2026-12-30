import assert from "node:assert/strict";
import { test } from "node:test";
import { observed, outage, describe, validate, factorAt, available, policies, history, summarize } from "./qqq-history.ts";
import { sampleCases, score, type Review } from "./review-sample.ts";
import results from "./qqq-review.json" with { type:"json" };
import { LIVE, REGISTRY, STOCKS } from "./stocks.ts";

test("QQQ has two continuous effective changes and the frozen sources agree",()=>{
  validate(history);
  const qqq=STOCKS.find(s=>s.symbol==="QQQ")!;
  assert.equal(qqq.origin,history.origin);
  assert.equal(qqq.stellar,history.stellar);
  assert.equal(history.registry,REGISTRY);
  assert.equal(history.feedContract,LIVE.feed);
  assert.equal(history.chain.events.length,2);
  for(const e of history.chain.events){
    assert.equal(factorAt(e.announced),BigInt(e.before));
    assert.equal(factorAt(e.effective-1),BigInt(e.before));
    assert.equal(factorAt(e.effective),BigInt(e.after));
  }
  assert.equal(history.counts.length,48);
  assert.equal(history.feed.length,55);
  assert.equal(summarize().mismatchedConfirmations,0);
  assert.equal(new Set(history.hourly.rows.map(([t])=>Math.floor(t/86400))).size,83);
});

test("a future ledger cannot change an earlier estimate",()=>{
  const h=structuredClone(history);
  const baseline=observed();
  const first=h.feed.findIndex(p=>p.time>h.start);
  h.feed[first].price*=2;
  const replay=observed(h);
  assert.deepEqual(replay[0],baseline[0]);
  const j=replay.findIndex(r=>r.time>=h.feed[first].time);
  assert.ok(j>0);
  assert.deepEqual(replay[j-1],baseline[j-1]);
  assert.notEqual(replay[j].estimate,baseline[j].estimate);
  for(const p of baseline) assert.ok(p.countAt<=p.time && p.priceAt<=p.time);
});

test("48-hour market replay has consistent denominators and no count drift",()=>{
  const rows=observed(), r=summarize().market;
  assert.equal(rows.length,780);
  assert.ok(rows.every(p=>p.countErrorBps===0));
  assert.deepEqual(r.map(x=>x.eligibleSeconds),[2867,166636,172800,172800,88276]);
  assert.deepEqual(r.map(x=>[x.served,x.blockedGood,x.servedBad]),[
    [11,728,0],[700,80,41],[780,0,41],[780,0,41],[376,373,10]]);
  assert.ok(Math.abs(r[2].meanBps!-14.33553073)<0.000001);
  assert.ok(Math.abs(r[2].worstBps!-75.19598916)<0.000001);
  for (const a of r) {
    assert.equal(a.served+a.blockedGood+a.blockedBad,a.n);
    assert.equal(a.blockedBad+a.servedBad,a.above);
    assert.equal(a.falsePositiveRate,a.blockedGood/739);
  }
});

test("expiry includes the exact boundary and no served prices means no MAE",()=>{
  const p=observed()[0],policy=policies[0];
  assert(available({...p,countAt:p.time-60},policy));
  assert(!available({...p,countAt:p.time-61},policy));
  assert(!available({...p,priceAt:p.time+1},policy));
  assert.equal(describe(outage(24),policy).meanBps,null);
  assert.equal(describe([{...p,errorBps:50}],policies[2],50).above,0);
  assert.equal(describe([{...p,errorBps:51}],policies[2],50).falsePositiveRate,null);
});

test("simulated interruption isolates multiplier error on real prices",()=>{
  assert.equal(outage(0).filter(p=>p.errorBps!==0).length,0);
  const rows=outage(24), listing=describe(rows,policies[2],5), day=describe(rows,policies[3],5);
  assert.equal(rows.length,575);
  assert.deepEqual([listing.blockedBad,listing.blockedGood,listing.servedBad],[14,0,0]);
  assert.deepEqual([day.blockedBad,day.blockedGood,day.servedBad],[0,0,14]);
  assert.ok(rows.every(p=>Math.abs(p.errorBps-p.countErrorBps)<1e-8));
  assert.throws(()=>outage(-1));
  assert.throws(()=>outage(49));
});

test("refuse incomplete, unordered or inconsistent inputs",()=>{
  for(const mutate of [
    (h:typeof history)=>{h.feed=[]},
    (h:typeof history)=>{h.counts.reverse()},
    (h:typeof history)=>{h.chain.events[1].before="1"},
    (h:typeof history)=>{h.minutes.rows[1][1]=0},
    (h:typeof history)=>{h.feed[1].asOf=h.feed[1].time+1}
  ]) {
    const h=structuredClone(history);
    mutate(h);
    assert.throws(()=>observed(h));
  }
});

test("eight blinded features and recorded model answers re-score offline",()=>{
  const cases=sampleCases();
  assert.deepEqual(cases,results.cases);
  assert.equal(new Set(cases.map(c=>c.time)).size,8);
  assert.equal(cases.filter(c=>c.expected==="flag").length,4);
  for(const c of cases) assert.deepEqual(Object.keys(c.features),["priceAgeSeconds","countAgeSeconds","gapToFiveMinuteOldCloseBps"]);
  for(const row of Object.values(results.results)){
    const answers=Object.fromEntries(cases.map((c,i)=>[c.id,row.decisions[i] as Review]));
    assert.deepEqual(score(answers),row.totals);
  }
  assert.equal(score(Object.fromEntries(cases.map(c=>[c.id,c.lagRule]))).correct,5);
  assert.throws(()=>score({}));
});
