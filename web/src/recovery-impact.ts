import {history,observed,factorAt} from "./qqq-history.ts";
import {REPORT_OFFSET,reportDeadline} from "./watch.ts";

export const attempts=[180,480]; // :26 and :31 for the :23 slot
export function recoveryImpact(latency:number,sourceAvailable=true){
  if(!Number.isSafeInteger(latency)||latency<0||latency>300) throw Error("Invalid elapsed time");
  const synthetic:{slot:number;attempt:number;confirmed:number;count:string}[]=[];
  const last=(time:number)=>history.counts.filter(c=>c.time<=time).at(-1)!;
  const firstSlot=Math.floor((history.start-REPORT_OFFSET)/3600)*3600+REPORT_OFFSET;
  for(let slot=firstSlot;slot<history.end;slot+=3600){
    for(const delay of attempts){
      const attempt=slot+delay, confirmed=attempt+latency;
      if(attempt<history.start||confirmed>=history.end||!sourceAvailable) continue;
      const known=last(attempt);
      if(last(confirmed).time>=slot || synthetic.some(r=>r.slot===slot)) continue;
      if(BigInt(known.count)!==factorAt(attempt) ||
        history.chain.events.some(e=>e.announced<=confirmed && e.effective>=attempt))continue;
      synthetic.push({slot,attempt,confirmed,count:known.count});
    }
  }
  const points=observed();
  const compare=(recover:boolean)=>{
    let holds=0, falsePauses=0,missed=0;
    for(const p of points){
      const latest=recover?Math.max(p.countAt,...synthetic.filter(t=>t.confirmed<=p.time).map(t=>t.confirmed)):p.countAt;
      const hold=reportDeadline(latest)<=p.time;
      const bad=Math.abs(p.errorBps)>50;
      if(hold)holds++;
      if(hold&&!bad)falsePauses++;
      if(!hold&&bad)missed++;
    }
    return {holds,falsePauses,missed,available:points.length-holds,minutes:points.length};
  };
  return {latency,sourceAvailable,synthetic,before:compare(false),after:compare(true)};
}
