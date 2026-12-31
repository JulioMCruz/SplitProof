import {routeQuery,units,decimal} from "./exit-model.ts";
type Observation={i:number;target:number;start:number;lot:string;url:string;http:number;serverTime:string;
  state:string;out:string;policy5:string;policy6:string;hash:string};
const lot="0.0688503";
const loan=39670780n;
const cap=(r:Observation,percent:bigint)=>units(r.out)*(100n-percent)/100n*9n/10n;

// Recorded price sensitivity only. No signature, authorization or trade.
// The final interval compares two different quotes at the expiry boundary.
export function exitWindow(text:string,seconds:15|30|60){
  const rows:Observation[]=text.trim().split("\n").map(s=>JSON.parse(s));
  const url=routeQuery("SPY",lot);
  if(rows.length!==161 || ![15,30,60].includes(seconds))throw Error("Incomplete window");
  rows.forEach((r,i)=>{
    if(r.i!==i || r.lot!==lot || r.url!==url || r.http!==200 || r.state!=="route"
      || !/^\d+\.\d{7}$/.test(r.out)||units(r.out)<=0n||!Number.isSafeInteger(r.start)
      ||r.target!==1798733296166+15000*i||Math.abs(r.start-r.target)>3000
      ||!Number.isFinite(Date.parse(r.serverTime))||Math.abs(Date.parse(r.serverTime)-r.start)>12000
      ||String(cap(r,5n))!==r.policy5||String(cap(r,6n))!==r.policy6||!/^[0-9a-f]{64}$/.test(r.hash))
      throw Error("Invalid observation");
  });
  const pairs=Array.from({length:40},(_,i)=>{
    const a=rows[4*i],b=rows[4*i+seconds/15];
    return {start:a.start,from:a.out,to:b.out,first:decimal(cap(a,5n)),second:decimal(cap(b,5n)),
      before:cap(a,5n)>=loan,after:cap(b,5n)>=loan};
  });
  const lost=pairs.filter(p=>p.before&&!p.after);
  const gained=pairs.filter(p=>!p.before&&p.after);
  return {pairs,lost,gained,accepted5:rows.filter(r=>cap(r,5n)>=loan).length,
    accepted6:rows.filter(r=>cap(r,6n)>=loan).length};
}
