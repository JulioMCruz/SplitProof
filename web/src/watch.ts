import type { Count, Stock } from "./stocks.ts";

// Mirrors the six-hour freshness limit used by scripts/live.sh. The poller is advisory.
// A matching count does not say anything about price availability or borrower health.
export const MAX_AGE = 6 * 3600;
export const POLL_SECONDS = 60;
// UTC slots at :23, with five minutes for the registry transaction to settle.
// A manual confirmation at :22 does not satisfy the upcoming :23 slot.
export const REPORT_OFFSET = 23*60;
export const REPORT_GRACE = 5*60;
export function reportDeadline(checkedAt:number) {
  return (Math.floor((checkedAt-REPORT_OFFSET)/3600)+1)*3600+REPORT_OFFSET+REPORT_GRACE;
}
export type Entry = Count & { checkedAt: number };
export type Level = "check" | "review" | "upcoming" | "match";
type Schedule = { next: string; effectiveAt: number } | null;
function schedule(count?: Count): Schedule {
  if (!count || count.now === count.next || !Number.isSafeInteger(count.effectiveAt) ||
      count.effectiveAt <= 0 || count.effectiveAt > 253402300799 || count.next <= 0n) return null;
  return { next: factor(count.next), effectiveAt: count.effectiveAt };
}

export type Reading = {
  symbol: string;
  level: Level;
  reason: string;
  source: string;
  registry: string;
  sourceChange: Schedule;
  registryChange: Schedule;
  checkedAt: number | null;
};

export function factor(n: bigint): string {
  const d = n.toString().padStart(19, "0");
  return (d.slice(0, -18) + "." + d.slice(-18)).replace(/0+$/, "").replace(/\.$/, "");
}

export function inspect(symbol: string, origin: Count | undefined, copy: Entry | undefined, now: number): Reading {
  const event = origin && origin.now !== origin.next ? origin : copy && copy.now !== copy.next ? copy : undefined;
  function result(level: Level, reason: string): Reading {
    return {
      symbol, level, reason,
      source: origin ? factor(origin.now) : "—", registry: copy ? factor(copy.now) : "—",
      sourceChange: schedule(origin), registryChange: schedule(copy),
      checkedAt: copy && copy.checkedAt > 0 && copy.checkedAt <= 253402300799 ? copy.checkedAt : null,
    };
  }
  if (!origin || !copy || !Number.isSafeInteger(now) || !Number.isSafeInteger(copy.checkedAt) ||
      copy.checkedAt <= 0 || copy.checkedAt > now + 60 ||
      [origin, copy].some(c => c.now <= 0n || c.next <= 0n || !Number.isSafeInteger(c.effectiveAt) ||
        c.effectiveAt < 0 || c.effectiveAt > 253402300799 || (c.now !== c.next && c.effectiveAt === 0))) {
    return result("check", "Missing or invalid data. Recheck both sources.");
  }
  if (now - copy.checkedAt > MAX_AGE) return result("check", "Registry confirmation is over six hours old.");
  if (origin.now !== copy.now) return result("review", "Share counts disagree. Check the reporter before using the quote.");
  if (origin.next !== copy.next || (event && origin.effectiveAt !== copy.effectiveAt))
    return result("review", "The next share count or effective time differs. Check the announcement.");
  if (event && event.effectiveAt <= now) return result("review", "Change is due. Wait for fresh counts.");
  if (event) return result("upcoming", "Change announced. Check the closing window and pre-event price.");
  if (now >= reportDeadline(copy.checkedAt))
    return result("review", "Scheduled report missing after :28 UTC. Hold until the registry confirms again.");
  return result("match", "Share counts agree.");
}

export function scan(stocks: Pick<Stock, "symbol">[], source: Count[], registry: Entry[], now: number) {
  if (stocks.length !== source.length || stocks.length !== registry.length || !stocks.length)
    throw new Error("Incomplete batch. Check the data providers.");
  const readings = stocks.map(({ symbol }, index) => inspect(symbol, source[index], registry[index], now));
  const order = { review: 0, check: 1, upcoming: 2, match: 3 };
  return readings.sort((a,b) => order[a.level] - order[b.level] || a.symbol.localeCompare(b.symbol));
}

export function exitStatus(readings: Reading[]) {
  if (!readings.length || readings.some(r => r.level === "check")) return 2;
  return readings.some(r => r.level !== "match") ? 1 : 0;
}

export async function live() {
  const { STOCKS, fromRobinhoodChain, fromRegistry } = await import("./stocks.ts");
  const [origin, registry] = await Promise.all([fromRobinhoodChain(), fromRegistry()]);
  return scan(STOCKS, origin, registry, Math.floor(Date.now() / 1000));
}

// Times are controlled ledger offsets, in seconds. The Rust integration test runs both pools.
export function replay(reported: boolean, offset: 0 | 120 | 180) {
  const epoch = 1_800_003_600;
  const one = 10n ** 18n;
  const posted = reported && offset >= 120;
  const reviewed = posted && offset === 180;
  const count = posted ? 8n * one : one;
  const reading = inspect("SNDK", { now: 8n * one, next: 8n * one, effectiveAt: epoch },
    { now: count, next: count, effectiveAt: posted ? epoch : 0, checkedAt: posted ? epoch + 120 : epoch - 3600 },
    epoch + offset);
  return {
    offset, reading, phase: reviewed ? "Guardian confirms" : posted ? "Report arrives" : "Report missing",
    plain: posted ? "Lends $100" : "Refuses · $899.10 collateral",
    guarded: reviewed ? "Lends $100" : posted ? "Paused · no price" : "Refuses · $899.10 collateral",
  };
}
