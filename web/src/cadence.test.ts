import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect, reportDeadline, exitStatus } from "./watch.ts";
import { quote, defaultInputs } from "./pool-quote.ts";
import { cadence, paired, priceBudget } from "./cadence.ts";
import { priceTick, GET } from "./refresh.ts";
import config from "../../vercel.json" with { type:"json" };
import {earlyReplay} from "./early-check.ts";
import early from "./early-run.json" with { type:"json" };

const midnight=1800000000;
const due=midnight+23*60;
const limit=due+300;
const source={now:10n**18n,next:10n**18n,effectiveAt:0};
const inspectAt=(checkedAt:number,time:number)=>inspect("QQQ",source,{...source,checkedAt},time);

test("the schedule is anchored to UTC regardless of the previous delivery delay",()=>{
  assert.equal(reportDeadline(due-1),limit);
  assert.equal(reportDeadline(due),limit+3600);
  assert.equal(reportDeadline(due+600),limit+3600);
  assert.equal(inspectAt(due-3600,limit-1).level,"match");
  assert.equal(exitStatus([inspectAt(due-1,limit)]),1);
  assert.equal(inspectAt(due,limit).level,"match");
  assert.equal(inspectAt(limit+100,limit+101).level,"match");
  assert.equal(inspectAt(due,limit+3600).level,"review");
  assert.equal(inspectAt(due, due+21601).level,"check");
});

test("an estimate expires at the first missed slot even when prices keep advancing",()=>{
  const data={symbol:"QQQ",origin:source,copy:{...source,checkedAt:due-3600},observed:limit-10,
    price:10000000n,priceAt:limit-10};
  assert.equal(quote(data,defaultInputs,limit-1).expiresAt,limit);
  assert.equal(quote(data,defaultInputs,limit-1).state,"estimate");
  assert.equal(quote({...data,priceAt:limit},defaultInputs,limit).availableCents,null);
  assert.equal(quote({...data,copy:{...source,checkedAt:limit},observed:limit},defaultInputs,limit).state,"estimate");
});

test("weekday price-only slots complement the hourly refresh with no shared minute",()=>{
  const cron=config.crons.find(c=>c.path==="/api/prices")!.schedule.split(" ");
  assert.equal(cron.slice(1).join(" "),"13-20 * * 1-5");
  assert.equal(config.crons.find(c=>c.path==="/api/refresh")!.schedule,"23 * * * *");
  assert.deepEqual([...cron[0].split(",").map(Number),23].sort((a,b)=>a-b),
    Array.from({length:20},(_,i)=>2+i*3));
});

test("neither scheduler route accepts an unauthenticated request",async()=>{
  const req=new Request("https://example.invalid");
  assert.equal((await GET(req)).status,401);
  assert.equal((await priceTick(req)).status,401);
});

test("paired replay uses prior closes only and counts all early holds",()=>{
  const c=cadence();
  assert.deepEqual([c.pairedMinutes,c.hourly.above,c.faster.above],[621,37,0]);
  assert.deepEqual([c.scheduledHoldMinutes,c.inBandHeld,c.aboveBandHeld],[90,90,0]);
  const {hourly,faster}=paired();
  for (const [i,p] of hourly.entries()) {
    assert.equal(p.time,faster[i].time);
    assert(p.time-p.priceAt>=60 && p.time-p.priceAt<=3600);
    assert(p.time-faster[i].priceAt>=60 && p.time-faster[i].priceAt<=300);
  }
});

test("early testnet replay refuses before hard expiry and rejects inconsistent receipts",()=>{
  earlyReplay(early);
  for (const change of [{time:early.steps[5].time+60},{hash:early.steps[7].hash},{preimage:early.steps[8].preimage}]) {
    const copy=structuredClone(early);
    Object.assign(copy.steps[9],change);
    assert.throws(()=>earlyReplay(copy));
  }
});

test("fixed interval price-only budget uses publication age and leaves a margin for delay",()=>{
  assert.equal(priceBudget(300).covered,14199);
  assert.equal(priceBudget(180).covered,9900);
  assert.equal(priceBudget(180).total,9900);
  assert.throws(()=>priceBudget(0));
  assert.throws(()=>priceBudget(180,[]));
});
