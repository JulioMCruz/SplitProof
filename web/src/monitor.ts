import captured from "./late-run.json" with {type:"json"};
import { MAX_AGE, POLL_SECONDS, reportDeadline, type Reading } from "./watch.ts";

// Limit the screen snapshot to two poll intervals even if the tab is paused.
// A known report deadline, event or expiry can invalidate it sooner.
export function validThrough(rows: Reading[], observed: number) {
  let until = observed + POLL_SECONDS * 2000;
  for (const row of rows) {
    if (row.checkedAt && row.level !== "check") {
      until = Math.min(until, (row.checkedAt + MAX_AGE + 1) * 1000);
      if (row.level === "match") until = Math.min(until,reportDeadline(row.checkedAt) * 1000);
    }
    for (const plan of [row.sourceChange,row.registryChange]) {
      if (plan && plan.effectiveAt * 1000 > observed) until = Math.min(until,plan.effectiveAt * 1000);
    }
  }
  return until;
}

export type Alert = {
  symbol: string;
  level: Reading["level"];
  source: string;
  registry: string;
  reason: string;
  first: number;
  observed: number;
};

export type Log = { open: Alert[]; history: Alert[] };
export const emptyLog = (): Log => ({open:[], history:[]});
const limit = 200;

// Only a positive match can close an alert. A failed request or an omitted
// token is not a recovery. Times are observations in the browser, in ms.
export function updateLog(previous: Log, readings: Reading[], observed: number): Log {
  const open = new Map(previous.open.map(a => [a.symbol, a]));
  const changes: Alert[] = [];
  for (const {symbol, level, source, registry, reason} of readings) {
    const old = open.get(symbol);
    if (level === "match" && !old) continue;
    if (old && level === old.level && old.source === source && old.registry === registry && old.reason === reason) continue;
    const alert = {symbol, level, source, registry, reason, first:old?.first ?? observed, observed};
    if (level === "match") open.delete(symbol);
    else open.set(symbol, alert);
    changes.push(alert);
  }
  return {open:[...open.values()], history:[...changes,...previous.history].slice(0,limit)};
}

// Session storage can be unavailable, truncated or from an older version.
export function restoreLog(raw: string | null): Log {
  if (!raw) return emptyLog();
  try {
    const value = JSON.parse(raw);
    const valid = (a: Alert) => ["match","review","check","upcoming"].includes(a.level) &&
      [a.symbol,a.source,a.registry,a.reason].every(v => typeof v === "string" && v.length <= 240) &&
      [a.first,a.observed].every(n => Number.isSafeInteger(n) && n > 0 && n < 8.64e15);
    if (Array.isArray(value.open) && Array.isArray(value.history) &&
      value.history.length <= limit && value.open.length <= 47 &&
      value.open.every((a: Alert) => valid(a) && a.level !== "match") && value.history.every(valid)) return value;
  } catch { /* Ignore damaged session data. */ }
  return emptyLog();
}

const step = (label: string) => captured.steps.find(s => s.label === label)!;
const start = step("late_price").time * 1000;
const [, mismatch, match] = captured.samples;
const elapsed = (ms: number) => "+" + (ms - start) / 1000 + "s";
const tick = (ms: number) => "+" + Number(((ms - start) / 1000).toFixed(1)) + "s";
function ledger(label: string, title: string, detail: string) {
  const tx = step(label);
  return {
    at:tx.time * 1000, offset:elapsed(tx.time * 1000), title, detail,
    href:"https://stellar.expert/explorer/testnet/tx/"+tx.hash,
    link:"Ledger " + tx.ledger, kind:"Ledger close"
  };
}
function poll(sample: typeof mismatch, title: string, detail: string) {
  return {
    at:sample.observed, offset:tick(sample.observed), title,
    detail:"Source " + sample.source + " · Registry " + sample.registry + ". " + detail,
    href:"./evidence.html#late-run", link:"Observer record", kind:"Local observation"
  };
}

export const events = [
  ledger("late_price","Price changed","The simulated split takes effect. Both pools still see one share per token."),
  poll(mismatch,"Count mismatch","The observer flags SNDK at the first poll after the split. Both pools still undervalue the collateral."),
  ledger("late_report","Report received","The registry confirms eight shares. SplitProof withholds the price pending review."),
  ledger("paused","Loan refused","The control lends $100. SplitProof refuses the same request while the price is on hold."),
  poll(match,"Counts aligned","The observer clears the count alert. The oracle still requires review before lending."),
  ledger("late_review","Price restored","The guardian confirms the adjusted price. The protected pool can quote again."),
  ledger("resumed","Loan approved","Both pools lend $100. The protected pool waited for the guardian to confirm the price.")
];
