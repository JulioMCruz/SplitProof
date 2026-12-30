import {symbols,replayPosition} from "./replay-position.ts";

export const sessions=["2026-12-31","2027-01-04","2027-01-05","2027-01-06","2027-01-07"];
export const opening=(day:string)=>Date.parse(day+"T14:30:00Z")/1000;
export function slot(time:number){
  const day=new Date(time*1000).toISOString().slice(0,10);
  const minute=Math.floor((time-opening(day))/60);
  if(day==="2026-12-30"&&minute>=390)return {day:"preflight",minute:0};
  return sessions.includes(day)&&minute>=0&&minute<390?{day,minute}:null;
}
export type Sample={symbol:string;state:"hold"|"estimate"|"error";reason:string;price:string|null;
  priceAt:number|null;source:string|null;registry:string|null;checkedAt:number|null;
  reference:string|null;availableCents:string|null;observed:number};
export type Point={minute:number;time:number;block:string|null;blockTime:number|null;rows:Sample[]};
export type Log=Record<string,Point>;
export function append(log:Log,p:Point){
  if(Object.hasOwn(log,p.minute))return false;
  if(p.rows.length!==symbols.length||symbols.some((s,i)=>p.rows[i]?.symbol!==s))throw Error("Incomplete sample");
  log[String(p.minute)]=p;
  return true;
}
const pct=(n:number,d:number)=>d?+(100*n/d).toFixed(3):null;
export function metrics(logs:Record<string,Log>,time:number,symbol:string){
  let planned=0,reads=0,estimated=0,holds=0,errors=0,paired=0,inBand=0,blocked=0,above=0,unsafe=0;
  let pending=0,interrupted=0,sum=0,overLimit=0,comparable=0;
  const recovery:number[]=[];
  const replay=replayPosition(symbol)!;
  for(const day of sessions){
    const dayLog=logs[day]??{};
    let since:number|null=null;
    const due=Math.max(0,Math.min(390,Math.floor((time-opening(day))/60)));
    planned+=due;
    for(let i=0;i<due;i++){
      const row=dayLog[i]?.rows.find(r=>r.symbol===symbol);
      if(!row||row.state==="error"){
        if(row){reads++;errors++}
        if(since!==null){interrupted++;since=null}
        continue;
      }
      reads++;
      if(row.state==="estimate"){
        estimated++;
        if(since!==null){recovery.push((i-since)*60);since=null}
      }else{holds++;since??=i}
      if(!row.reference||BigInt(row.reference)<=0n)continue;
      const ref=BigInt(row.reference);
      if(row.state==="estimate"&&row.availableCents!==null){
        comparable++;
        const limit=BigInt(replay.source.collateralUnits)*ref*70n/(10n**36n*10000n*100n);
        const debt=(BigInt(replay.source.debtUnits)+9999n)/10000n;
        if(BigInt(row.availableCents)>=5000000n&&limit<debt+5000000n)overLimit++;
      }
      if(!row.price||BigInt(row.price)<=0n)continue;
      // Testnet price at 7 decimals versus Morpho's USDG-per-token price at 24.
      const diff=BigInt(row.price)*10n**17n-ref;
      const absolute=diff<0n?-diff:diff;
      sum+=Number(absolute)/Number(ref)*10000;
      paired++;
      if(absolute*10000n<=50n*ref){inBand++;if(row.state==="hold")blocked++}
      else {above++;if(row.state==="estimate")unsafe++}
    }
    if(since!==null)pending++;
  }
  recovery.sort((a,b)=>a-b);
  const percentile=(p:number)=>recovery[Math.ceil(p*recovery.length)-1]??null;
  return {symbol,planned,reads,missing:planned-reads,estimated,holds,errors,availabilityPct:pct(estimated,planned),
    paired,meanAbsoluteBps:paired?+(sum/paired).toFixed(2):null,inBand,inBandHolds:blocked,inBandHoldPct:pct(blocked,inBand),
    above50bps:above,estimatesAbove50bps:unsafe,comparable,requestsAboveReference:overLimit,
    recoveries:recovery.length,medianSeconds:percentile(.5),p95Seconds:percentile(.95),unresolved:pending,interrupted};
}
