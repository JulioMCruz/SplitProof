// What the shares in one Stellar account have paid. The page "Your shares" and `npm run statement` read
// it from Stellar's main network. It only reads: no signature, no key, and the address goes nowhere else.
//
//   const told = await statement("G…");
//   told.shares      BENJI held now, with the 7 decimals of Stellar, as a whole number
//   told.nights      every dividend that reached it, newest first
//   told.months      what each month started with, bought, was paid, sold and ended with
//   told.quiet       the days that paid it nothing, while it held shares the whole day
//   told.whole       false when the account has more payments than the page reads
//   await missed(told.quiet)   the ones of those days when the fund did pay other accounts
//
// Every night the fund sends new shares, with a memo such as "DIVR 2026-12-27 0.011329949%". A share is
// worth $1.00, so the shares it pays are also its dollars.

import { BENJI_ISSUER as ISSUER } from "./issuers.ts";
import { HORIZON, MEMO } from "./night.ts";

export type Night = {
  /** The day the fund writes in the payment, and when it reached the account, in milliseconds. */
  date: string;
  paid: number;
  /** Shares held just before, the rate as the fund writes it in percent, and the new shares. */
  held: bigint;
  percent: string;
  amount: bigint;
  hash: string;
};
/** Shares at the start, bought or received, paid as dividends, sold or sent, and at the end. */
export type Month = {
  month: string;
  start: bigint;
  more: bigint;
  amount: bigint;
  nights: number;
  less: bigint;
  end: bigint;
};
/** A day without a payment, and where to look for what the fund did last that night, on Horizon. */
export type Quiet = { date: string; cursor: string };
export type Statement = {
  address: string;
  shares: bigint;
  nights: Night[];
  months: Month[];
  quiet: Quiet[];
  whole: boolean;
};

/** An operation of Stellar, as Horizon writes it. Each kind has some of these. */
type Operation = {
  id: string;
  type: string;
  created_at: string;
  asset_code?: string;
  asset_issuer?: string;
  from?: string;
  to?: string;
  amount?: string;
  source_amount?: string;
  source_asset_code?: string;
  source_asset_issuer?: string;
  asset?: string;
  source_account?: string;
  claimant?: string;
  asset_balance_changes?: { asset_code?: string; asset_issuer?: string; from?: string; to?: string; amount: string }[];
  transaction_hash: string;
  paging_token: string;
  transaction?: { memo?: string };
};
export type Balance = { balance: string; asset_code?: string; asset_issuer?: string };

/** A cent of a share. The fund rounds, and two numbers this close are the same payment. */
export const CENT = 100_000n;
const PAGE = 200;
/** Fifteen pages are 3,000 operations: more than a year for every account seen so far. */
const MOST_PAGES = 15;
/** Questions to Horizon at the same time, because it counts them. */
const AT_ONCE = 6;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The fund pays between 9 PM and 7 AM the next morning, UTC, and sells shares from about noon. */
const MORNING = 9 * HOUR;
/** With less than a hundredth of a share, a night can pay less than Stellar can write. */
const ENOUGH = 100_000n;

/** "1,234.5" on Stellar is 12345000000 units. Amounts always come with 7 decimals. */
export const units = (amount: string) => BigInt(amount.replace(".", ""));
export const inShares = (amount: bigint) => Number(amount) / 1e7;

/** Stellar has no such account, or the address has a typing mistake. */
export class NoAccount extends Error {}
export class BadAddress extends Error {}

/** What an account holds, or `NoAccount` when Stellar does not know it. */
export async function balancesOf(address: string): Promise<Balance[]> {
  const account = await ask<{ balances: Balance[] }>(`/accounts/${address}`);
  return account.balances;
}

export async function statement(
  address: string,
  balances?: Balance[],
  onNights: (count: number) => void = () => {},
  now = Date.now(),
): Promise<Statement> {
  const held = (balances ?? (await balancesOf(address))).find(
    ({ asset_code, asset_issuer }) => asset_code === "BENJI" && asset_issuer === ISSUER,
  );
  const shares = held ? units(held.balance) : 0n;
  const told: Statement = { address, shares, nights: [], months: [], quiet: [], whole: true };
  // Nothing to undo, and the account of an exchange can have millions of other operations.
  if (!held) return told;

  // From the newest operation back, undoing each one, to know what the account held before it.
  let before = shares;
  let cursor = "";
  const moves: Move[] = [];
  const finish = async (whole: boolean) => {
    // The last day whose dividend has had time to arrive.
    const until = Math.floor((now - DAY - MORNING) / DAY) * DAY;
    if (told.nights.length > 0 && Date.parse(told.nights[0]!.date) < until && shares >= ENOUGH) {
      // Nothing has moved here since, so the fund's own last payment says where Stellar is by now.
      const [last] = await read(ISSUER, "payments", 1);
      if (last) moves.unshift({ at: Date.parse(last.created_at), ledger: ledgerOf(last), before: shares, moved: 0n });
    }
    const months = byMonth(told.nights, moves, shares);
    return { ...told, whole, months, quiet: quietDays(told.nights, moves, shares, until) };
  };
  for (let page = 1; ; page++) {
    const some = await read(address, "operations", PAGE, cursor);
    const claimed = await claims(some, address);
    for (const one of some) {
      const moved = claimed.get(one.id) ?? change(one, address);
      before -= moved;
      const at = Date.parse(one.created_at);
      const [, date, percent] = MEMO.exec(one.transaction?.memo ?? "") ?? [];
      // Anybody can write the same words in a payment. Only the fund pays a dividend.
      const dividend = date && percent && moved > 0n && one.from === ISSUER;
      moves.push({ at, ledger: ledgerOf(one), before, moved: dividend ? 0n : moved });
      if (dividend) {
        told.nights.push({ date, paid: at, held: before, percent, amount: moved, hash: one.transaction_hash });
      }
    }
    onNights(told.nights.length);
    if (some.length < PAGE || page === MOST_PAGES) return finish(some.length < PAGE);
    cursor = some.at(-1)!.paging_token;
  }
}

/**
 * An operation of any kind: when it was, its ledger, the shares that the account held before it, and
 * how many it moved, without the dividends.
 */
type Move = { at: number; ledger: number; before: bigint; moved: bigint };

// Horizon numbers an operation by its ledger, in the high 32 bits.
const ledgerOf = ({ paging_token }: Operation) => Number(BigInt(paging_token) >> 32n);

/** The days since the first dividend that paid nothing on shares held all day. */
function quietDays(nights: Night[], moves: Move[], shares: bigint, until: number): Quiet[] {
  if (nights.length === 0) return [];
  const paid = new Set(nights.map(({ date }) => date));
  const quiet: Quiet[] = [];
  // `moves` goes from the newest to the oldest, and so do the days.
  let newer = 0;
  const first = Date.parse(nights.at(-1)!.date);
  for (let start = until; start > first; start -= DAY) {
    const date = new Date(start).toISOString().slice(0, 10);
    const end = start + DAY;
    while (newer + 1 < moves.length && moves[newer + 1]!.at >= end) newer++;
    if (paid.has(date)) continue;
    const [after, before] = [moves[newer]!, moves[newer + 1]!];
    // What it held when the day ended, and before each payment of that day.
    let least = after.at >= end ? after.before : shares;
    for (let at = newer; at < moves.length && moves[at]!.at >= start; at++) {
      if (moves[at]!.before < least) least = moves[at]!.before;
    }
    if (least < ENOUGH) continue;
    // Ledgers close at an even pace, so the next morning falls in proportion between two payments.
    const part = (end + MORNING - before.at) / Math.max(after.at - before.at, 1);
    const ledger = Math.round(before.ledger + part * (after.ledger - before.ledger));
    quiet.push({ date, cursor: `${BigInt(ledger) << 32n}` });
  }
  return quiet;
}

/** Whether the fund paid anybody on a day, already asked or on its way. */
const asked = new Map<string, Promise<boolean>>();

/** The days when the fund paid other accounts and not this one. On the rest it paid nobody. */
export async function missed(quiet: Quiet[]): Promise<string[]> {
  const missing: string[] = [];
  for (let from = 0; from < quiet.length; from += AT_ONCE) {
    const some = quiet.slice(from, from + AT_ONCE);
    const paid = await Promise.all(
      some.map(({ date, cursor }) => {
        if (!asked.has(date)) asked.set(date, paidAnybody(date, cursor));
        return asked.get(date)!;
      }),
    ).catch((error) => {
      for (const { date } of some) asked.delete(date);
      throw error;
    });
    missing.push(...some.filter((_, index) => paid[index]).map(({ date }) => date));
  }
  return missing;
}

/** The fund pays about a thousand accounts in one go, so they are the last thing it did that night. */
async function paidAnybody(date: string, cursor: string): Promise<boolean> {
  for (let page = 1; page <= MOST_PAGES; page++) {
    const some = await read(ISSUER, "payments", PAGE, cursor);
    const paid = some.some(
      (one) => one.from === ISSUER && isBenji(one) && MEMO.exec(one.transaction?.memo ?? "")?.[1] === date,
    );
    if (paid) return true;
    // Only what happened before that day is left, so there was no payment.
    const last = some.at(-1);
    if (!last || Date.parse(last.created_at) < Date.parse(date)) return false;
    cursor = last.paging_token;
  }
  throw new Error(`Too much happened after ${date} to know if the fund paid.`);
}

/** How an operation changed the shares of BENJI in an account. */
function change(one: Operation, address: string): bigint {
  const signed = (from?: string, to?: string, amount = "0.0000000") =>
    (to === address ? units(amount) : 0n) - (from === address ? units(amount) : 0n);
  if (one.type === "create_claimable_balance") {
    // It leaves the account at once, and somebody claims it later.
    return one.asset === `BENJI:${ISSUER}` ? signed(one.source_account, undefined, one.amount) : 0n;
  }
  // A contract can move several tokens in one call.
  if (one.asset_balance_changes) {
    return one.asset_balance_changes
      .filter(isBenji)
      .reduce((all, { from, to, amount }) => all + signed(from, to, amount), 0n);
  }
  const arrived = isBenji(one) ? signed(undefined, one.to, one.amount) : 0n;
  // An exchange on the way sends one asset and delivers another.
  const sent = one.source_amount
    ? { asset_code: one.source_asset_code, asset_issuer: one.source_asset_issuer, amount: one.source_amount }
    : one;
  return arrived + (isBenji(sent) ? signed(one.from, undefined, sent.amount) : 0n);
}

const isBenji = ({ asset_code, asset_issuer }: { asset_code?: string; asset_issuer?: string }) =>
  asset_code === "BENJI" && asset_issuer === ISSUER;

/** What the account claimed. The operation does not say how much, and its effects do. */
async function claims(some: Operation[], address: string): Promise<Map<string, bigint>> {
  const found = new Map<string, bigint>();
  const mine = some.filter((one) => one.type === "claim_claimable_balance" && one.claimant === address);
  type Effect = { type: string; account: string; amount: string; asset_code?: string; asset_issuer?: string };
  for (let from = 0; from < mine.length; from += AT_ONCE) {
    await Promise.all(
      mine.slice(from, from + AT_ONCE).map(async ({ id }) => {
        const effects = await records<Effect>(`/operations/${id}/effects?limit=20`);
        const credit = effects.find((one) => one.type === "account_credited" && one.account === address);
        found.set(id, credit && isBenji(credit) ? units(credit.amount) : 0n);
      }),
    );
  }
  return found;
}

/** What the published rate gives on the shares that the account held. */
export function due({ held, percent }: Pick<Night, "held" | "percent">): bigint {
  const [whole = "0", decimals = ""] = percent.split(".");
  const scale = 100n * 10n ** BigInt(decimals.length);
  return (held * BigInt(whole + decimals) + scale / 2n) / scale;
}

/** The nights that were paid on another number of shares than the account held at that moment. */
export const others = (nights: Night[]) =>
  nights.filter((night) => {
    const apart = night.amount - due(night);
    return apart >= CENT || apart <= -CENT;
  });

/** How many shares a night was really paid on. */
export function paidOn({ amount, percent }: Pick<Night, "amount" | "percent">): bigint {
  const [whole = "0", decimals = ""] = percent.split(".");
  const rate = BigInt(whole + decimals);
  return rate === 0n ? 0n : (amount * 100n * 10n ** BigInt(decimals.length)) / rate;
}

export const total = (nights: Night[]) => nights.reduce((sum, { amount }) => sum + amount, 0n);

/** Every month since the first dividend or purchase, oldest first. A dividend counts on its own day. */
function byMonth(nights: Night[], moves: Move[], shares: bigint): Month[] {
  if (nights.length === 0) return [];
  const months = new Map<string, Month>();
  const month = (at: number) => new Date(at).toISOString().slice(0, 7);
  const real = moves.filter(({ moved }) => moved !== 0n).map(({ at }) => month(at));
  const all = [...real, nights[0]!.date.slice(0, 7), nights.at(-1)!.date.slice(0, 7)].sort();
  for (let name = all[0]!; name <= all.at(-1)!; name = after(name)) {
    months.set(name, { month: name, start: 0n, more: 0n, amount: 0n, nights: 0, less: 0n, end: 0n });
  }
  for (const { date, amount } of nights) {
    const one = months.get(date.slice(0, 7))!;
    one.amount += amount;
    one.nights++;
  }
  for (const { at, moved } of moves) {
    if (moved > 0n) months.get(month(at))!.more += moved;
    if (moved < 0n) months.get(month(at))!.less -= moved;
  }
  // From the shares held now, back to the first day.
  const told = [...months.values()];
  let end = shares;
  for (const one of told.toReversed()) {
    one.end = end;
    end = one.start = end - one.more - one.amount + one.less;
  }
  return told;
}

function after(month: string): string {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return number === 12 ? `${year + 1}-01` : `${year}-${`${number + 1}`.padStart(2, "0")}`;
}

/** Every payment as a table that a spreadsheet opens. */
export const table = (nights: Night[]) =>
  [
    "Day,Paid at (UTC),Shares held before,Rate in percent,New shares,Value in dollars,Transaction",
    ...nights.map(({ date, paid, held, percent, amount, hash }) =>
      [
        date,
        new Date(paid).toISOString(),
        decimal(held),
        percent,
        decimal(amount),
        decimal(amount),
        hash,
      ].join(","),
    ),
  ].join("\n") + "\n";

/** 123450000 units as "12.3450000", with nothing lost on the way. */
export function decimal(amount: bigint): string {
  const digits = `${amount < 0n ? -amount : amount}`.padStart(8, "0");
  return `${amount < 0n ? "-" : ""}${digits.slice(0, -7)}.${digits.slice(-7)}`;
}

/** What happened in an account, newest first, from its last operation or from an earlier point. */
function read(address: string, kind: "operations" | "payments", limit: number, cursor = "") {
  const query = new URLSearchParams({ order: "desc", limit: `${limit}`, join: "transactions" });
  if (cursor) query.set("cursor", cursor);
  return records<Operation>(`/accounts/${address}/${kind}?${query}`);
}

const records = async <T>(path: string) =>
  (await ask<{ _embedded: { records: T[] } }>(path))._embedded.records;

async function ask<T>(path: string, attempt = 1): Promise<T> {
  try {
    const response = await fetch(HORIZON + path, { signal: AbortSignal.timeout(15_000) });
    if (response.status === 400) throw new BadAddress("That is not an address.");
    if (response.status === 404) throw new NoAccount("Stellar's main network has no such account.");
    if (!response.ok) throw new Error(`Stellar answered ${response.status}.`);
    return (await response.json()) as T;
  } catch (error) {
    const final = error instanceof NoAccount || error instanceof BadAddress;
    if (final || attempt === 4) throw error;
    await new Promise((done) => setTimeout(done, 1_000 * attempt));
    return ask(path, attempt + 1);
  }
}
