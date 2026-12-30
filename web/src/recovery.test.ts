import {test} from "node:test";
import assert from "node:assert/strict";
import config from "../../vercel.json" with {type:"json"};
import saved from "./mainnet-case.json" with {type:"json"};
import run from "./recovery-run.json" with {type:"json"};
import {candidates,lastSlot,type Sample} from "./recover.ts";
import {validateRun} from "./recovery-check.ts";
import {recoveryImpact,attempts} from "./recovery-impact.ts";
import {recoveryTick} from "./refresh.ts";
import {reportDeadline} from "./watch.ts";
import {STOCKS,STAND_IN} from "./stocks.ts";

const slot=lastSlot(1800000000);
const unit=10n**18n;
const count={now:unit,next:unit,effectiveAt:slot-7200};
const row={...count,checkedAt:slot-3600};
const a:Sample={head:{number:"0xa",hash:"a",time:slot+178},counts:[count]};
const b:Sample={head:{number:"0xb",hash:"b",time:slot+180},counts:[count]};
const select=(first=a,second=b,latest=row,now=slot+185)=>candidates(slot,now,[row],first,second,[latest]);

test("the real trade is the +14s input to Blend, at six USDG decimals",()=>{
  const swap=saved.market.swaps[0];
  assert.equal(saved.split.effective,1795185000);
  assert.equal(BigInt(saved.split.after),BigInt(saved.split.before)*8n);
  assert.equal(swap.block,119120475);
  assert.equal(swap.time-saved.split.effective,14);
  assert.equal(BigInt(swap.usdgUnits)*unit/-BigInt(swap.tokenUnits),715162440n);
  assert.equal(swap.priceMicros,715162440);
  assert.ok(saved.stellar.time<saved.pause.time && swap.time<saved.resume.time);
});
test("both source heads must be fresh, advancing and in the same retry window",()=>{
  assert.deepEqual(select(),[0]);
  assert.throws(()=>select(a,a));
  for(const head of [{...b.head,number:a.head.number},{...b.head,hash:a.head.hash},
    {...b.head,time:slot+190},{...b.head,time:NaN}]){
    assert.throws(()=>select(a,{...b,head}));
  }
  assert.throws(()=>select(a,b,row,slot+224));
  assert.throws(()=>select(a,b,row,slot+841));
  assert.throws(()=>select({...a,counts:[]}));
});
test("ignore changed, pending, expired observations and overlapping primary writes",()=>{
  for(const delta of [{next:8n*unit},{now:2n*unit,next:2n*unit},{effectiveAt:slot+30},
    {effectiveAt:0},{now:0n,next:0n}]){
    const counts=[{...count,...delta}];
    assert.deepEqual(select({...a,counts}),[]);
    assert.deepEqual(select(a,{...b,counts}),[]);
    assert.deepEqual(select(a,b,{...row,...delta}),[]);
  }
  for(const checkedAt of [0,slot-1,slot,slot+1])assert.deepEqual(select(a,b,{...row,checkedAt}),[]);
  assert.deepEqual(candidates(slot,slot+185,[row,row],{...a,counts:[count,count]},
    {...b,counts:[{...count,next:2n},count]},[row,row]),[1]);
});
test("cron retries before and after the deadline and rejects anonymous calls",async()=>{
  assert.equal(slot%3600,23*60);
  assert.equal(lastSlot(slot-1),slot-3600);
  assert.equal(lastSlot(slot),slot);
  assert.equal(reportDeadline(row.checkedAt),slot+300);
  const schedule=config.crons.find(c=>c.path==="/api/recovery")!.schedule;
  assert.equal(schedule,attempts.map(s=>(slot%3600+s)/60).join(",")+" * * * *");
  assert.equal((await recoveryTick(new Request("https://example.org/api/recovery"))).status,401);
});
test("accelerated registry trace is complete, ordered and idempotent",()=>{
  assert.equal(validateRun(run),37);
  assert.equal(run.steps.slice(-4).reduce((n,t)=>n+t.stroops,0),207328);
  assert.deepEqual(run.tokens,[...STOCKS,STAND_IN].map(s=>s.stellar));
  assert.deepEqual(run.batches.map(g=>g.retry.confirmedAt-run.attempt),[7,17,27,37]);
  assert.ok(run.batches[2].tokens.includes(STOCKS.find(s=>s.symbol==="QQQ")!.stellar));
  for(const change of [(r:typeof run)=>r.steps[1].hash=r.steps[0].hash,
    (r:typeof run)=>r.batches[0].retry.blocks.reverse(),(r:typeof run)=>r.batches[1].checked++,
    (r:typeof run)=>r.batches[2].retry.confirmedAt++,(r:typeof run)=>r.repeat.recovered++,
    (r:typeof run)=>r.code="bad"]){
    const copy=structuredClone(run);
    change(copy);
    assert.throws(()=>validateRun(copy));
  }
});
test("recovery can restore in-band minutes without retroactively correcting prices",()=>{
  const trial=recoveryImpact(validateRun(run));
  assert.deepEqual(trial.before,{minutes:780,available:690,holds:90,falsePauses:90,missed:41});
  assert.deepEqual(trial.after,{minutes:780,available:779,holds:1,falsePauses:1,missed:41});
  assert.ok(trial.synthetic.every(t=>t.confirmed-t.attempt===37));
  assert.deepEqual(recoveryImpact(37,false).after,trial.before);
  assert.throws(()=>recoveryImpact(-1));
});
