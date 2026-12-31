import {append, metrics, opening, sessions, type Log, type Point} from "./pilot-metrics.ts";
import {symbols} from "./replay-position.ts";
import {authentic} from "./verify-report.ts";

export const firstDay = sessions[0];
export const closeTime = opening(firstDay) + 390 * 60;

// Snapshot only after the final sampler's 55-second execution window.
export function archiveWindow(time: number) {
  return time >= closeTime + 120 && time < closeTime + 3600;
}

export function summarizeDay(rows: Point[], issuedAt: number, archived: boolean) {
  if (!Number.isSafeInteger(issuedAt) || (archived && issuedAt < closeTime + 120)) throw Error("Invalid timestamp");
  const log: Log = {};
  const start = opening(firstDay);
  for (const point of rows) {
    const {minute, time} = point;
    if (!Number.isInteger(minute) || minute < 0 || minute >= 390 || !Number.isSafeInteger(time)
      || Math.floor((time - start) / 60) !== minute || time > issuedAt
      || point.rows.some(r => !["estimate", "hold", "error"].includes(r.state)
        || !Number.isSafeInteger(r.observed) || Math.floor((r.observed - start) / 60) !== minute)
      || !append(log, point)) throw Error("Invalid or duplicate observation");
  }
  const until = Math.min(issuedAt, closeTime);
  const results = symbols.map(symbol => metrics({[firstDay]: log}, until, symbol));
  const {planned, reads} = results[0];
  const status = issuedAt < start ? "Scheduled" : issuedAt < closeTime ? "In progress" :
    reads === 390 ? "Complete" : "Ended with gaps";
  const recent=Math.min(60,planned);
  let consecutive=0;
  while(consecutive<planned&&log[planned-1-consecutive])consecutive++;
  const captured=Array.from({length:recent},(_,i)=>log[planned-1-i]).filter(Boolean).length;
  let trailingMissing=0;
  while(trailingMissing<planned&&!log[planned-1-trailingMissing])trailingMissing++;
  const capturePct=recent?+(100*captured/recent).toFixed(2):null;
  return {date:firstDay, archived, status, planned, reads, results, recent, captured, consecutive, trailingMissing, capturePct};
}

export async function verifyDay(report: Record<string, unknown>) {
  if (!await authentic(report) || report.kind !== "pilot-log" || report.date !== firstDay ||
      !Array.isArray(report.rows) || typeof report.issuedAt !== "number")
    throw Error("Expected a signed Dec 31 log from SplitProof");
  return summarizeDay(report.rows, report.issuedAt, report.archived === true);
}

// A signed observation can be intact but old. Never present an interim
// snapshot as the session close, or an empty denominator as 0% availability.
export function sessionSummary(day:ReturnType<typeof summarizeDay>,issuedAt:number,now:number){
  if(!Number.isSafeInteger(now)||issuedAt>now+60) throw Error("Invalid clock");
  if(!day.archived && now-issuedAt>180) throw Error("Snapshot too old");
  if(day.status==="Scheduled")return "Starts Dec 31 at 14:30 UTC · No market minutes due yet.";
  const q=day.results.find(r=>r.symbol==="QQQ")!;
  if(!day.planned)return "Recording the first minute. No completed observations yet.";
  const pct=q.availabilityPct===null?"—":q.availabilityPct+"%";
  const error=q.paired?q.meanAbsoluteBps+" bps mean absolute gap over "+q.paired+" pairs":"No price pairs yet";
  const recovery=q.recoveries?q.p95Seconds+"s p95 recovery over "+q.recoveries+(q.recoveries===1?" recovery":" recoveries"):"No completed recoveries";
  return [day.archived?"Signed close · "+day.status:day.planned===390?"Awaiting signed close":"In progress",
    day.trailingMissing>=2?"Capture alert · "+day.trailingMissing+" consecutive missing minutes":"Recent capture "+day.capturePct+"%",
    q.estimated+"/"+q.planned+" eligible ("+pct+")",q.holds+(q.holds===1?" hold":" holds"),q.errors+(q.errors===1?" error":" errors"),
    q.missing+" missing",day.captured+"/"+day.recent+" recent minutes recorded",day.consecutive+" consecutive",error,q.inBand?q.inBandHolds+"/"+q.inBand+" in-band holds":"No in-band pairs",recovery].join(" · ");
}
