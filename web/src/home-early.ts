// What the home page shows and says about a stock split when the price of a share changes first: the same
// healthy loan in two pools, and somebody who tries to sell it. One pool counts the new price once, and takes
// a good loan for a bad one. The other has SplitProof. No page here, so the tests can read it too.

import type { Receipt, Side } from "./fund.ts";
import { TOKENS } from "./home-split.ts";
import type { Card, Line } from "./home-words.ts";
import type { Frame } from "./run.ts";

export const EARLY_STEPS = ["borrow", "price", "sell", "split", "compare"] as const;
export type EarlyStep = (typeof EARLY_STEPS)[number];
/** The transactions behind each step. */
const SENT: Record<EarlyStep, readonly Frame["step"][]> = {
  borrow: ["opened", "announced"],
  price: ["changed"],
  sell: ["struck"],
  split: ["followed", "reopened"],
  compare: ["retried", "lent"],
};
/** What ten tokens are really worth before and after the split, and what they look like in between, in dollars. */
export const WORTH = {
  before: TOKENS.many * TOKENS.before,
  after: TOKENS.many * TOKENS.shares * TOKENS.after,
  seen: TOKENS.many * TOKENS.after,
};

const dollars = (amount: number) => `$${Math.round(amount).toLocaleString("en-US")}`;
const POOL = { plain: "careful", vault: "guarded" } as const;

/** How far a run is. A step counts once its last transaction is there. */
export const reachedEarly = (frames: readonly Frame[]): EarlyStep | null =>
  EARLY_STEPS.findLast((one) => frames.some(({ step }) => step === SENT[one].at(-1))) ?? null;

const said = (frames: readonly Frame[], step: Frame["step"], side: Side) =>
  frames.find((one) => one.step === step)?.outcome?.[POOL[side]];

/** Whether each pool did what the page says about it. */
export const earlyAsTold = (frames: readonly Frame[]): boolean =>
  said(frames, "struck", "plain") === "went-through" &&
  said(frames, "struck", "vault") === "no-price" &&
  said(frames, "retried", "plain") === "in-liquidation" &&
  said(frames, "retried", "vault") === "healthy-loan" &&
  said(frames, "lent", "vault") === "went-through";

/** What the borrower can lose: the stock that is up for sale, less the loan. */
export function atRisk(side: Side, frames: readonly Frame[]): number {
  if (said(frames, "struck", side) !== "went-through") return 0;
  return WORTH.after - frames.at(-1)![POOL[side]].debt;
}

/** One pool at one step. */
export function cardEarly(side: Side, step: EarlyStep | null, frames: readonly Frame[]): Card {
  const plain = side === "plain";
  const now = step && frames.findLast((one) => SENT[step].includes(one.step));
  const early = step === null || step === "borrow";
  const loan = now ? now[POOL[side]].debt : 0;
  const stock = early ? WORTH.before : WORTH.after;
  const tricked = plain && step === "price";
  const right = step === "split" || step === "compare";
  const why = plain
    ? `It ${right ? "saw" : "sees"} ${TOKENS.many} shares at the new price, ${dollars(WORTH.seen)}, and ${right ? "took" : "takes"} a good loan for a bad one`
    : right
      ? "Both numbers are right again, and the loan is healthy"
      : "No price until both numbers have changed, so nobody can sell";
  const drawing = `Stock worth ${dollars(stock)}, and a loan of ${dollars(loan)}.${tricked ? ` This pool sees ${dollars(WORTH.seen)} of stock.` : ""}`;
  const forSale = plain && !early && !tricked;
  const cover = { stock: tricked ? WORTH.seen : stock, loan, square: 500, ...(tricked && { name: "Stock, as it sees it" }), ...(forSale && { name: "Stock, for sale", forSale }) };
  const card = { why: early ? "" : why, drawing, paid: false, half: false, sold: false, final: false, cover };
  switch (step) {
    default:
      return { number: dollars(stock), unit: step ? `of stock, and a loan of ${dollars(loan)}` : "of stock to start with", ...card };
    case "price":
      if (plain) return { number: dollars(WORTH.seen), unit: `is what it sees. The stock is worth ${dollars(stock)}`, ...card };
      return { number: "No price", unit: "Only one of the two numbers has changed", ...card };
    case "sell":
      if (plain) return { number: "For sale", unit: `a healthy loan, with ${dollars(stock)} of stock`, ...card };
      return { number: "Refused", unit: "so the loan is as safe as before", ...card };
    case "split":
      if (plain) return { number: "Still for sale", unit: `although it sees ${dollars(stock)} of stock now`, ...card };
      return { number: "Open again", unit: `8 × $${TOKENS.after} fits the $${TOKENS.before} before`, ...card };
    case "compare": {
      const unit = plain ? "that the borrower can lose, on a healthy loan" : `at risk, and it lends again: ${dollars(TOKENS.more)}`;
      return { number: dollars(atRisk(side, frames)), unit, ...card, final: true };
    }
  }
}

/** One sentence for the step on screen. */
export function sentenceEarly(step: EarlyStep | null, frames: readonly Frame[]): string {
  switch (step) {
    default:
      return "The same 10 SanDisk tokens go into both.";
    case "borrow":
      return `The same healthy loan in both: ${dollars(TOKENS.loan)} on 10 SanDisk tokens.`;
    case "price":
      return "The new price of a share is here. A token still counts as one share.";
    case "sell":
      return "Somebody tries to sell both loans, as if the stock had crashed.";
    case "split":
      return "Now the share count is here: a token stands for 8 shares.";
    case "compare":
      return `The pool that multiplies puts a healthy loan up for sale, with ${dollars(atRisk("plain", frames))} of the borrower's in it. With SplitProof, nobody can.`;
  }
}

/** What is going on while the next step is on its way. */
export const DOING_EARLY: Record<EarlyStep, string> = {
  borrow: "Opening two pools, with the same $4,000 loan in each…",
  price: "The stock splits, and the price of a share changes first…",
  sell: "Trying to sell both loans…",
  split: "The share count is on its way…",
  compare: "Trying again, now that both numbers are right…",
};

/** The receipts as a table. Both pools answer in the same transaction. */
export function linesEarly(frames: readonly Frame[]): Line[] {
  const rows: [title: string, step: Frame["step"], plain: string, vault: string][] = [
    ["Borrow", "opened", "Loan", "Loan"],
    ["The split is announced", "announced", "", "Announcement"],
    ["The price changes", "changed", `$${TOKENS.after}`, `$${TOKENS.after}`],
    ["Somebody tries to sell the loan", "struck", "Auction started", "Refused, no price"],
    ["The share count changes", "followed", "8 shares", "8 shares"],
    ["SplitProof checks both", "reopened", "", "Open again"],
    ["Somebody tries again", "retried", "Already for sale", "Refused, the loan is healthy"],
    [`An ordinary loan of ${dollars(TOKENS.more)}`, "lent", "Refused, for sale", `Lent ${dollars(TOKENS.more)}`],
  ];
  return rows.flatMap(([title, step, plain, vault]) => {
    const hash = frames.find((one) => one.step === step)?.hash;
    const cell = (name: string): Receipt[] => (hash && name ? [{ hash, name }] : []);
    return hash ? [{ title, plain: cell(plain), vault: cell(vault) }] : [];
  });
}
