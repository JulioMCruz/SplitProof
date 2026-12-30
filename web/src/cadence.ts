import {history, observed, describe, policies, type Point} from "./qqq-history.ts";
import {reportDeadline} from "./watch.ts";

// Isolate sampling frequency. Both feeds observe the same one-minute closes, with a
// full minute of publication latency. No overnight carry or look-ahead.
export function paired(rows:Point[]=observed()) {
  const hourly:Point[]=[], faster:Point[]=[];
  let hour:Point|undefined, fast:Point|undefined;
  for (let i=1; i<rows.length; i++) {
    const previous=rows[i-1], current=rows[i];
    if (current.time-previous.time!==60) {
      hour=fast=undefined;
      continue;
    }
    const minute=new Date(previous.time*1000).getUTCMinutes();
    if (minute===23) hour=previous;
    if (minute%5===3) fast=previous;
    if (!hour || !fast) continue;
    // The multiplier was constant in this sample, so token ratios equal share ratios.
    const sample=(p:Point):Point=>({...current,priceAt:p.time,estimate:p.reference,
      priceTx:"",errorBps:10000*(p.reference/current.reference-1)});
    hourly.push(sample(hour));
    faster.push(sample(fast));
  }
  return {hourly,faster};
}

export function cadence() {
  const rows=observed();
  if (history.chain.events.some(e=>e.effective>=history.start && e.effective<history.end))
    throw new Error("Requires a constant multiplier");
  const {hourly,faster}=paired(rows);
  const stats=(samples:Point[])=>describe(samples,policies[2],50);
  const held=rows.filter(p=>p.time>=reportDeadline(p.countAt));
  return {
    minutes:rows.length, pairedMinutes:hourly.length, publicationLagSeconds:60,
    hourly:{...stats(hourly),name:"Hourly simulation"},
    faster:{...stats(faster),name:"Five-minute simulation"},
    scheduledHoldMinutes:held.length,
    inBandHeld:held.filter(p=>Math.abs(p.errorBps)<=50).length,
    aboveBandHeld:held.filter(p=>Math.abs(p.errorBps)>50).length,
    firstHold:held[0]?.time, lastHold:held.at(-1)?.time,
  };
}

// Sensitivity analysis only. Repeat each observed price age at publication
// with a fixed interval between posts. Isolate the price gate from all others.
export function priceBudget(interval:number,posts=history.feed){
  if(!Number.isSafeInteger(interval)||interval<=0||!posts.length)throw Error("Invalid cadence");
  const ages=posts.map(p=>p.time-p.asOf);
  if(ages.some(a=>!Number.isSafeInteger(a)||a<0))throw Error("Invalid publication age");
  const covered=ages.reduce((n,age)=>n+Math.min(interval,Math.max(0,300-age)),0);
  return {interval,posts:ages.length,minAge:Math.min(...ages),maxAge:Math.max(...ages),
    covered,total:interval*ages.length,share:covered/(interval*ages.length)};
}
