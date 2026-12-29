// The words and numbers of the page "Your shares".

import { inShares, others, total, type Month, type Night } from "./statement.ts";

const figure = (value: number, digits: number) =>
  value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Dollars, and enough decimals to see what a small account was paid in one night. */
export const money = (value: number) =>
  `$${figure(value, value > 0 && value < 0.01 ? 4 : 2)}`;

export const dollars = (amount: bigint) => money(inShares(amount));

/** The same, short enough to stand on a bar. */
export function onBar(amount: bigint): string {
  const value = inShares(amount);
  if (value < 10_000) return dollars(amount);
  return `$${value.toLocaleString("en-US", { notation: "compact", maximumSignificantDigits: 3 })}`;
}

export const sharesOf = (amount: bigint) => figure(inShares(amount), 2);

/** The same, with enough decimals to see what a small account was paid in a month. */
export const inFull = (amount: bigint) => dollars(amount).slice(1);

/** A number as it is, without decimals that say nothing. */
export const plain = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 6 });

/** "2026-12-27" as "Dec 27, 2026", or "December 27, 2026". */
export const dayOf = (date: string, month: "short" | "long" = "short") =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    day: "numeric",
    month,
    timeZone: "UTC",
    year: "numeric",
  });

/** "2026-12" as "Dec", and with its year where the list starts and every January. */
export function monthOf(month: string, first: boolean): string {
  const [year, number] = month.split("-") as [string, string];
  const name = new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
  return first || number === "01" ? `${name} ’${year.slice(2)}` : name;
}

/** "2026-12" as "Dec 2026". */
export const fullMonth = (month: string, name: "short" | "long" = "short") =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: name, timeZone: "UTC", year: "numeric" });

const nightsOf = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "night" : "nights"}`;

export const since = (nights: Night[], whole: boolean) =>
  `in ${nightsOf(nights.length)}, since ${dayOf(nights.at(-1)!.date, "long")}${whole ? "" : ", and more before that"}`;

/** What this account was paid in the year of its last dividend. */
export function inYear(nights: Night[]): { year: string; amount: bigint } {
  const year = nights[0]!.date.slice(0, 4);
  return { year, amount: total(nights.filter(({ date }) => date.startsWith(year))) };
}

/** Do the payments agree with the rate that the fund wrote in each of them? */
export function agree(nights: Night[]): { say: string; other: string; see: string } {
  const other = others(nights).length;
  const count = nights.length;
  if (other === 0) {
    const all = count === 1 ? "The one night matches" : `All ${nightsOf(count)} match`;
    return { say: `${all} the rate the fund published, on the shares this account held.`, other: "", see: "" };
  }
  return {
    say: `${(count - other).toLocaleString("en-US")} of ${nightsOf(count)} match the rate the fund published, on the shares this account held.`,
    other: `${other} ${other === 1 ? "was" : "were"} paid on another number of shares, as can happen around a purchase or a sale.`,
    see: other === 1 ? "See it" : `See the ${other}`,
  };
}

/** Did the fund pay other accounts on a day that paid nothing to this one? */
export function missing(days: string[], quiet: number): string {
  if (days.length === 0) {
    if (quiet === 0) return "No night is missing.";
    return `No night is missing: on the ${quiet === 1 ? "one day" : `${quiet} days`} without a payment, the fund paid nobody.`;
  }
  const some = days.slice(0, 3).map((day) => dayOf(day)).join("; ");
  const rest = days.length > 3 ? `; and ${days.length - 3} more` : "";
  return `The fund paid other accounts and not this one on ${days.length === 1 ? "one day" : `${days.length} days`}: ${some}${rest}.`;
}

/** Do purchases, dividends and sales lead to the shares held now? */
export function adds([first]: Month[], whole: boolean): string {
  if (!first || !whole || first.start < 0n) return "";
  if (first.start === 0n) {
    return "It all adds up: what it bought, was paid and sold since the first day gives the shares it holds now.";
  }
  return `It already held ${sharesOf(first.start)} shares when these records start, in ${fullMonth(first.month, "long")}.`;
}

/** The first and the last month are whole only if the account was paid from their first day to their last. */
export function whole({ month }: Pick<Month, "month">, nights: Night[], today = new Date()): boolean {
  if (month === today.toISOString().slice(0, 7)) return false;
  const first = nights.at(-1)!.date;
  return !first.startsWith(month) || Number(first.slice(8)) <= 2;
}

/** What to say about something that is not the address of an account, or `null` when it can be one. */
export function wrong(address: string): string | null {
  if (/^G[A-Z2-7]{55}$/.test(address)) return null;
  if (/^S[A-Z2-7]{55}$/.test(address)) {
    return "That is a secret key, so this page has erased it. An address starts with G. Never paste a secret key on a page.";
  }
  if (/^[CM]/.test(address) && address.length > 50) {
    return "Paste the address of an account, which starts with G.";
  }
  return "That is not a Stellar address. It has 56 letters and numbers, and it starts with G.";
}
