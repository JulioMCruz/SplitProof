// Every dividend that BENJI paid from December 1 to 27, 2026, one payment of each night, read from
// Stellar's main network: `npm run nights`. With `-- --year` it reads the 365 days until December 27,
// 2026, in about a minute. It needs no key.
//
// It compares them with the list that `contracts/oracle/tests/mainnet.rs` takes through the vault, and
// `--write` makes that list. A day without a payment of its own is named, never filled in.

import { readFileSync, writeFileSync } from "node:fs";

const HORIZON = "https://horizon.stellar.org";
const ISSUER = "GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5";
const MEMO = /^DIVR (\d{4}-\d{2}-\d{2}) ([\d.]+)%$/;
const YEAR = process.argv.includes("--year");
const [FIRST, LAST] = [YEAR ? "2025-12-28" : "2026-12-01", "2026-12-27"];
const LIST = YEAR ? "benji-year.txt" : "benji-nights.txt";
const FILE = new URL(`../../contracts/oracle/tests/data/${LIST}`, import.meta.url);
const HEADER = `${
  YEAR
    ? `# Every dividend that BENJI paid from December 28, 2025 to December 27, 2026, read from Stellar's main
# network with web/src/nights.ts --year. Six days have no payment of their own, because the one beside
# them covers several: 2026-01-01, 02-01, 03-01, 08-01, 08-02 and 11-01.`
    : `# Every dividend that BENJI paid from December 1 to 27, 2026, read from Stellar's main network with
# web/src/nights.ts. Each night has its own payment, on weekends and on Christmas Day too.`
}
# The day and the rate in percent, as the fund writes them in each payment, when this payment was made,
# and its transaction.
`;
/** How many parts of the year to read at once. More would be rude to a server that is free. */
const AT_ONCE = YEAR ? 6 : 1;

const HOUR = 3_600_000;
/** Stellar closes a ledger about every five seconds. Every answer corrects what this gets wrong. */
const PACE = 5_000;
/** The payments of a day are made between 21:45 UTC and 06:30 of the next morning. At 14:00 they are
    over and the next ones are far away, so a guess can be wrong by seven hours. */
const OVER = 38 * HOUR;

type Night = { date: string; rate: string; paid: string; hash: string };
type Moment = { ledger: number; time: number };
type Payment = {
  created_at: string;
  from?: string;
  asset_code?: string;
  asset_issuer?: string;
  transaction_hash: string;
  paging_token: string;
  transaction?: { memo?: string };
};

async function get(path: string, attempt = 1): Promise<any> {
  const response = await fetch(`${HORIZON}/${path}`, { signal: AbortSignal.timeout(20_000) });
  // Slowly, because this server is free for everybody.
  await new Promise((done) => setTimeout(done, 300));
  if (response.ok) return response.json();
  const again = response.status === 429 || response.status >= 500;
  if (!again || attempt === 4) throw new Error(`Stellar answered ${response.status} for ${path}.`);
  const wait = Number(response.headers.get("retry-after")) || 15 * attempt;
  await new Promise((done) => setTimeout(done, 1_000 * wait));
  return get(path, attempt + 1);
}

const guess = (from: Moment, time: number) => from.ledger - Math.round((from.time - time) / PACE);

/** A ledger within half an hour of `time`. */
async function near(time: number): Promise<Moment> {
  const moment = (one: { sequence: number; closed_at: string }) => ({
    ledger: one.sequence,
    time: Date.parse(one.closed_at),
  });
  let found = moment((await get("ledgers?order=desc&limit=1"))._embedded.records[0]);
  while (Math.abs(found.time - time) > HOUR / 2) found = moment(await get(`ledgers/${guess(found, time)}`));
  return found;
}

/** The last payment of a night, going back from the moment when the night is over. */
async function night(date: string, from: Moment): Promise<{ night: Night | null; seen: Moment }> {
  let seen = from;
  let limit = 20;
  // An id on Stellar starts with the ledger it belongs to.
  let cursor = String(BigInt(guess(from, Date.parse(date) + OVER)) << 32n);
  while (seen.time > Date.parse(date)) {
    const query = `order=desc&limit=${limit}&join=transactions&cursor=${cursor}`;
    limit = 200;
    const payments: Payment[] = (await get(`accounts/${ISSUER}/payments?${query}`))._embedded.records;
    if (payments.length === 0) break;
    for (const one of payments) {
      cursor = one.paging_token;
      seen = { ledger: Number(BigInt(cursor) >> 32n), time: Date.parse(one.created_at) };
      // Anybody can send the fund a payment with a memo. Only the fund pays BENJI from its account.
      if (one.from !== ISSUER || one.asset_code !== "BENJI" || one.asset_issuer !== ISSUER) continue;
      const [, day, rate] = MEMO.exec(one.transaction?.memo ?? "") ?? [];
      if (day !== date || !rate) continue;
      return { night: { date, rate, paid: one.created_at, hash: one.transaction_hash }, seen };
    }
  }
  return { night: null, seen };
}

const dates: string[] = [];
for (let day = Date.parse(LAST); day >= Date.parse(FIRST); day -= 24 * HOUR) {
  dates.push(new Date(day).toISOString().slice(0, 10));
}
const nights: Night[] = [];
const missing: string[] = [];
const part = Math.ceil(dates.length / AT_ONCE);
await Promise.all(
  Array.from({ length: AT_ONCE }, async (_, index) => {
    const mine = dates.slice(index * part, (index + 1) * part);
    let moment = await near(Date.parse(mine[0]!) + OVER);
    for (const date of mine) {
      const found = await night(date, moment);
      moment = found.seen;
      if (found.night) nights.push(found.night);
      else missing.push(date);
    }
  }),
);
nights.sort((one, other) => one.date.localeCompare(other.date));
missing.sort();

const MILLION = 1_000_000;
const dollars = (value: number) =>
  `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
let worth = MILLION;
const months = new Map<string, { payments: number; paid: number }>();
if (!YEAR) console.log("What BENJI paid on $1,000,000, night by night, with one payment of each night\n");
for (const { date, rate, hash } of nights) {
  const paid = worth * Number(`${rate}e-2`);
  worth += paid;
  const month = months.get(date.slice(0, 7)) ?? { payments: 0, paid: 0 };
  months.set(date.slice(0, 7), { payments: month.payments + 1, paid: month.paid + paid });
  if (YEAR) continue;
  const day = new Date(date).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  const cells = [date, day, `${rate}%`.padEnd(12), dollars(paid).padStart(7)];
  console.log(`  ${cells.join("  ")}  https://stellar.expert/explorer/public/tx/${hash}`);
}
if (YEAR) {
  console.log(`What BENJI paid on $1,000,000 from ${FIRST} to ${LAST}, when every payment stays in\n`);
  for (const [month, { payments, paid }] of months) {
    console.log(`  ${month}  ${String(payments).padStart(2)} payments  ${dollars(paid).padStart(9)}`);
  }
}
for (const date of missing) console.log(`  ${date}  ${YEAR ? "no payment of its own" : "no payment found"}`);
const count = YEAR
  ? `${nights.length} payments, ${missing.length} days without one of their own`
  : `${nights.length} nights, ${missing.length} missing`;
console.log(`\n${count}: ${dollars(worth - MILLION)} on $1,000,000.`);
console.log("In a pool that takes the shares as they are, the borrower gets none of it.");

const lines = nights.map(({ date, rate, paid, hash }) => `${date} ${rate} ${paid} ${hash}`);
if (process.argv.includes("--write")) writeFileSync(FILE, `${HEADER}${lines.join("\n")}\n`);
const listed = readFileSync(FILE, "utf8").split("\n").filter((line) => /^\d/.test(line));
const equal = listed.join() === lines.join();
console.log(equal ? "The list of the tests says the same." : "The list of the tests is different.");
if (!equal) process.exitCode = 1;
