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
  return {date:firstDay, archived, status, planned, reads, results};
}

export async function verifyDay(report: Record<string, unknown>) {
  if (!await authentic(report) || report.kind !== "pilot-log" || report.date !== firstDay ||
      !Array.isArray(report.rows) || typeof report.issuedAt !== "number")
    throw Error("Expected a signed Dec 31 log from SplitProof");
  return summarizeDay(report.rows, report.issuedAt, report.archived === true);
}
