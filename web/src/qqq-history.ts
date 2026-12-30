import data from "./qqq-history.json" with { type: "json" };

export const history = data;
export const policies = [
  { name:"60s count", count:60, price:86400 },
  { name:"1h count", count:3600, price:86400 },
  { name:"6h count · listing", count:21600, price:86400 },
  { name:"24h count", count:86400, price:86400 },
  { name:"6h count · 30m price", count:21600, price:1800 }
];
type Policy = typeof policies[number];
type History = typeof data;
type Event = History["chain"]["events"][number];
export type Point = {
  time:number; countAt:number; priceAt:number; estimate:number; reference:number;
  errorBps:number; countErrorBps:number; countTx:string; priceTx:string;
};
const one = 10n ** 18n;
function requireData(ok:boolean) {
  if (!ok) throw new Error("Incomplete or inconsistent QQQ history");
}
function sorted(ts:number[]) {
  requireData(ts.length>0 && ts.every((t,i)=>Number.isSafeInteger(t) && (i===0 || t>ts[i-1])));
}
export function validate(h: History) {
  sorted(h.counts.map(c=>c.time));
  sorted(h.feed.map(p=>p.time));
  sorted(h.chain.events.map(e=>e.effective));
  const events=h.chain.events;
  for (const [i,e] of events.entries()) {
    requireData(e.announced<=e.effective && BigInt(e.before)>0n && BigInt(e.after)>0n &&
      (!i || e.before===events[i-1].after) && /^0x[0-9a-f]{64}$/.test(e.tx));
  }
  for (const series of [h.hourly,h.minutes]) {
    sorted(series.rows.map(r=>r[0]));
    requireData(series.rows.every(([t,p])=>t>=h.chain.bounds[0] && t<h.chain.bounds[1] &&
      Number.isSafeInteger(p) && p>0));
  }
  requireData(h.end-h.start===48*3600 && h.chain.bounds[1]>=h.end &&
    h.minutes.rows.every(([t])=>t>=h.start && t+60<=h.end));
  for (const rows of [h.counts,h.feed]) {
    requireData(rows[0].time<=h.start && rows.every(x=>x.time<h.end && /^[0-9a-f]{64}$/.test(x.tx)));
  }
  requireData(h.feed.every(p=>Number.isSafeInteger(p.price) && p.price>0 && p.asOf<=p.time && p.asOf>0));
  requireData(h.counts.every(c=>BigInt(c.count)>0n && c.effective<=c.time));
}
export function factorAt(t:number, events: Event[] = data.chain.events) {
  let value=events[0].before;
  for (const e of events) if (e.effective<=t) value=e.after;
  return BigInt(value);
}
function last<T extends {time:number}>(rows:T[], t:number) {
  let i=rows.length-1;
  while (i>=0 && rows[i].time>t) i--;
  if (i<0) throw new Error("Missing prior observation");
  return rows[i];
}
function point(time:number, countAt:number, priceAt:number, estimate:number, reference:number,
  count:bigint, actual:bigint, countTx="",priceTx=""): Point {
  return {time,countAt,priceAt,estimate,reference,errorBps:(estimate/reference-1)*10000,
    countErrorBps:(Number(count)/Number(actual)-1)*10000,countTx,priceTx};
}
// The close of the minute labelled t becomes known at t+60. Only ledger
// confirmations already visible at that instant may supply the estimate.
export function observed(h:History=data) {
  validate(h);
  return h.minutes.rows.map(([t,close])=>{
    const time=t+60;
    const c=last(h.counts,time), p=last(h.feed,time);
    const count=BigInt(c.count), actual=factorAt(time,h.chain.events);
    const estimate=Number(BigInt(p.price)*count/one)/1e7;
    const reference=close/1e6 * (Number(actual)/1e18);
    return point(time,c.time,p.asOf,estimate,reference,count,actual,c.tx,p.tx);
  });
}
// Apply a hypothetical count-only outage to real hourly opening prints.
// Use the identical underlying price on both sides to isolate count drift.
export function outage(hours:number, h:History=data) {
  validate(h);
  requireData(Number.isInteger(hours) && hours>=0 && hours<=48);
  return h.hourly.rows.map(([time,open])=>{
    const latest = (t:number) => Math.floor((t-23*60)/3600)*3600+23*60;
    let checked=latest(time);
    for(const event of h.chain.events) {
      if(hours && checked>=event.announced && checked<event.effective+hours*3600) checked=latest(event.announced-1);
    }
    const count=factorAt(checked,h.chain.events), actual=factorAt(time,h.chain.events);
    return point(time,checked,time,open/1e6*(Number(count)/1e18),open/1e6*(Number(actual)/1e18),count,actual);
  });
}

export const available = (p: Point, policy: Policy) => p.time>=p.countAt && p.time>=p.priceAt &&
  p.time-p.countAt<=policy.count && p.time-p.priceAt<=policy.price;
export function describe(rows:Point[], policy:Policy, threshold=50) {
  requireData(rows.length>0 && Number.isFinite(threshold) && threshold>=0);
  let ok=0, blockedGood=0, blockedBad=0, above=0, sum=0, usd=0, signed=0, worst=0;
  const absolute:number[]=[];
  for (const p of rows) {
    const error=Math.abs(p.errorBps);
    const bad=error>threshold;
    if (bad) above++;
    if (!available(p,policy)) {
      if (bad) blockedBad++;
      else blockedGood++;
      continue;
    }
    ok++;
    sum+=error;
    usd+=Math.abs(p.estimate-p.reference);
    signed+=p.errorBps;
    worst=Math.max(worst,error);
    absolute.push(error);
  }
  absolute.sort((a,b)=>a-b);
  const n=rows.length;
  return {name:policy.name,n,served:ok,coverage:ok/n,above,servedBad:above-blockedBad,blockedBad,blockedGood,
    falsePositiveRate:n>above ? blockedGood/(n-above) : null,
    meanBps:ok ? sum/ok:null,p95Bps:ok ? absolute[Math.ceil(ok*.95)-1]:null,
    worstBps:ok ? worst:null,meanUSD:ok ? usd/ok:null,biasBps:ok ? signed/ok:null};
}

// Seconds in [start,end) that pass both freshness checks. Report and price
// timestamps can differ from ledger arrival times. At exactly the limit a
// value is still valid, so the first invalid whole second is age + 1.
export function coveredSeconds(policy:Policy,h:History=data) {
  validate(h);
  const changes=[h.start,h.end,...h.feed.map(p=>p.time),...h.counts.map(c=>c.time)]
    .filter(t=>t>=h.start && t<=h.end).sort((a,b)=>a-b);
  let total=0;
  for(let i=0;i<changes.length-1;i++) {
    const t=changes[i];
    const until=Math.min(changes[i+1],last(h.counts,t).time+policy.count+1,last(h.feed,t).asOf+policy.price+1);
    total+=Math.max(0,until-t);
  }
  return total;
}

export function summarize() {
  const market=observed(),stress=outage(24);
  return {
    symbol:"QQQ",start:data.start,end:data.end,
    confirmations:data.counts.length,posts:data.feed.length,
    mismatchedConfirmations:data.counts.filter(c=>BigInt(c.count)!==factorAt(c.time)).length,
    marketThresholdBps:50,market:policies.map(p=>({...describe(market,p),eligibleSeconds:coveredSeconds(p)})),
    countOnlyThresholdBps:5,outageHours:24,stress:policies.slice(0,4).map(p=>describe(stress,p,5))
  };
}
