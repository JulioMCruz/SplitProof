// The last dividend that BENJI, Franklin Templeton's fund, paid on Stellar's main network. The page and
// `npm run night` read it from Stellar itself, in about three seconds.
//
//   const night = await lastNight();
//   night.date       "2026-12-27", the day the fund writes in each payment
//   night.rate       0.00011329949, new shares per share
//   night.amount     121124.25, all the new shares of that night
//   night.payments   1021
//   night.hash       the transaction with the largest payment
//   night.to         the account that received it
//   night.paid       when the last payment was made, in milliseconds
//
// Every night the fund sends one payment to each holder, with a memo such as
// "DIVR 2026-12-27 0.011329949%".

import { BENJI_ISSUER as ISSUER } from "./issuers.ts";

export const HORIZON = "https://horizon.stellar.org";
export const MEMO = /^DIVR (\d{4}-\d{2}-\d{2}) ([\d.]+)%$/;
/** The payments of one night take a minute. Until they are over, the night before is the last one. */
const SETTLED = 3 * 60_000;
/** A night is six pages of 200 payments. After this many without finding one, something changed. */
const MOST_PAGES = 60;

export type Night = {
  paid: number;
  date: string;
  rate: number;
  amount: number;
  payments: number;
  hash: string;
  to: string;
};

type Payment = {
  created_at: string;
  to?: string;
  type: string;
  asset_code?: string;
  asset_issuer?: string;
  amount?: string;
  transaction_hash: string;
  paging_token: string;
  transaction?: { memo?: string };
};

export async function lastNight(now = Date.now()): Promise<Night> {
  let night: Night | null = null;
  let largest = 0;
  let cursor = "";
  // From the newest payment back, until the whole night went by.
  for (let page = 0; page < MOST_PAGES; page++) {
    const payments = await before(cursor);
    if (payments.length === 0) break;
    cursor = payments.at(-1)!.paging_token;
    for (const one of payments) {
      const [, date, percent] = MEMO.exec(one.transaction?.memo ?? "") ?? [];
      const dividend = date && one.asset_code === "BENJI" && one.asset_issuer === ISSUER;
      if (night && (!dividend || date !== night.date)) {
        // Something else came in between, or the night is over.
        if (dividend) return rounded(night);
        continue;
      }
      const paid = Date.parse(one.created_at);
      if (!dividend || now - paid < SETTLED) continue;
      const amount = Number(one.amount);
      night ??= { paid, date, rate: Number(`${percent}e-2`), amount: 0, payments: 0, hash: "", to: "" };
      night.amount += amount;
      night.payments++;
      if (amount > largest) {
        largest = amount;
        [night.hash, night.to] = [one.transaction_hash, one.to ?? ""];
      }
    }
    // The payments of one night come within minutes of each other.
    const oldest = Date.parse(payments.at(-1)!.created_at);
    if (night && night.paid - oldest > 60 * 60_000) return rounded(night);
  }
  throw new Error("No dividend of BENJI was found on Stellar.");
}

const rounded = (night: Night): Night => ({
  ...night,
  amount: Math.round(night.amount * 1e7) / 1e7,
});

async function before(cursor: string, attempt = 1): Promise<Payment[]> {
  const query = new URLSearchParams({ order: "desc", limit: "200", join: "transactions" });
  if (cursor) query.set("cursor", cursor);
  try {
    const response = await fetch(`${HORIZON}/accounts/${ISSUER}/payments?${query}`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Stellar answered ${response.status}.`);
    const page = (await response.json()) as { _embedded: { records: Payment[] } };
    return page._embedded.records;
  } catch (error) {
    if (attempt === 4) throw error;
    await new Promise((done) => setTimeout(done, 1_000 * attempt));
    return before(cursor, attempt + 1);
  }
}
