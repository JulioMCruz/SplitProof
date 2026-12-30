// What the home page shows and says about a stock split: the same loan in two pools, and somebody who asks
// for more while only the share count has changed. One pool reads the latest price times the latest share
// count, and the other reads SplitProof. No page here, so the tests can read it too.

import type { Receipt, Side } from "./fund.ts";
import type { Card, Line } from "./home-words.ts";
import type { Frame } from "./run.ts";

export const SPLIT_STEPS = ["borrow", "split", "ask", "price", "compare"] as const;
export type SplitStep = (typeof SPLIT_STEPS)[number];
/** The transactions behind each step. */
const SENT: Record<SplitStep, readonly Frame["step"][]> = {
  borrow: ["opened", "announced"],
  split: ["changed"],
  ask: ["struck"],
  price: ["followed", "reopened"],
  compare: ["retried", "lent"],
};
/** The SanDisk tokens in each pool, and what is asked for. `after` is a share once it has split 8 for 1. */
export const TOKENS = { many: 10, shares: 8, before: 755.16, after: 89.91, loan: 4_000, ask: 20_000, more: 500 };

const dollars = (amount: number) => `$${Math.round(amount).toLocaleString("en-US")}`;
const POOL = { plain: "careful", vault: "guarded" } as const;

/** How far a run is. A step counts once its last transaction is there. */
export const reachedSplit = (frames: readonly Frame[]): SplitStep | null =>
  SPLIT_STEPS.findLast((one) => frames.some(({ step }) => step === SENT[one].at(-1))) ?? null;

/** What the stock is really worth, and the loan, once a step is done. */
export function cover(side: Side, step: SplitStep | null, frames: readonly Frame[]): { stock: number; loan: number } {
  const now = step && frames.findLast((one) => SENT[step].includes(one.step));
  const split = step !== null && step !== "borrow";
  const stock = TOKENS.many * (split ? TOKENS.shares * TOKENS.after : TOKENS.before);
  return { stock, loan: now ? now[POOL[side]].debt : 0 };
}
/** What the pool lent beyond what its stock is worth. */
export const missing = (side: Side, frames: readonly Frame[]) => {
  const { stock, loan } = cover(side, "compare", frames);
  return Math.max(0, loan - stock);
};

/** Whether each pool did what the page says about it. */
export function splitAsTold(frames: readonly Frame[]): boolean {
  const said = (step: Frame["step"], side: Side) => frames.find((one) => one.step === step)?.outcome?.[POOL[side]];
  return (
    said("struck", "plain") === "went-through" &&
    said("struck", "vault") === "no-price" &&
    said("retried", "vault") === "not-enough-collateral" &&
    said("lent", "vault") === "went-through"
  );
}

/** One pool at one step. */
export function cardSplit(side: Side, step: SplitStep | null, frames: readonly Frame[]): Card {
  const plain = side === "plain";
  const { stock, loan } = cover(side, step, frames);
  const early = step === null || step === "borrow";
  const right = step === "price" || step === "compare";
  const why = plain
    ? `It ${right ? "saw" : "sees"} ${TOKENS.shares * TOKENS.many} shares at the old price, ${dollars(TOKENS.shares * TOKENS.before * TOKENS.many)}, and ${right ? "lent" : step === "split" ? "would lend" : "lends"} on that`
    : right
      ? "Now both numbers are right. $20,000 more is still too much"
      : "No price until both numbers have changed, so nothing is lent";
  const drawing = `Stock worth ${dollars(stock)}, and a loan of ${dollars(loan)}.`;
  const card = { why: early ? "" : why, drawing, paid: false, half: false, sold: false, final: false, cover: { stock, loan, square: 1_000 } };
  switch (step) {
    default:
      return { number: dollars(stock), unit: step ? `of stock, and a loan of ${dollars(loan)}` : "of stock to start with", ...card };
    case "split": {
      const thinks = TOKENS.many * TOKENS.shares * TOKENS.before;
      if (plain) return { number: dollars(thinks), unit: `is what it sees. The stock is worth ${dollars(stock)}`, ...card };
      return { number: "No price", unit: "Only one of the two numbers has changed", ...card };
    }
    case "ask":
      if (plain) return { number: `Lent ${dollars(TOKENS.ask)}`, unit: "on stock that is not there", ...card };
      return { number: "Refused", unit: `so the loan is still ${dollars(loan)}`, ...card };
    case "price":
      if (plain) return { number: dollars(loan), unit: `is owed, on ${dollars(stock)} of stock`, ...card };
      return { number: "Open again", unit: `8 × $${TOKENS.after} fits the $${TOKENS.before} before`, ...card };
    case "compare": {
      const unit = plain ? "missing in the pool" : `short. Refused ${dollars(TOKENS.ask)} again. Lent ${dollars(TOKENS.more)}.`;
      return { number: dollars(missing(side, frames)), unit, ...card, final: true };
    }
  }
}

/** One sentence for the step on screen. */
export function sentenceSplit(step: SplitStep | null, frames: readonly Frame[]): string {
  switch (step) {
    default:
      return "The same 10 SanDisk tokens go into both.";
    case "borrow":
      return `The same loan in both: ${dollars(TOKENS.loan)} on 10 SanDisk tokens.`;
    case "split":
      return "A token stands for 8 shares now. The price of a share is still the old one.";
    case "ask":
      return `Somebody asks both pools for ${dollars(TOKENS.ask)} more.`;
    case "price":
      return `The new price of a share is here: $${TOKENS.after}.`;
    case "compare":
      return `The pool that multiplies ends ${dollars(missing("plain", frames))} short. With SplitProof, nothing is missing.`;
  }
}

/** What the page says when it opens, at the step where both pools answer. */
export const opensOn = (frames: readonly Frame[]) =>
  `Without SplitProof, ${dollars(cover("plain", "ask", frames).loan)} of debt is backed by ${dollars(cover("plain", "ask", frames).stock)} of stock. With SplitProof, the ${dollars(TOKENS.ask)} request is refused.`;

/** What is going on while the next step is on its way. */
export const DOING_SPLIT: Record<SplitStep, string> = {
  borrow: "Opening two pools, with the same $4,000 loan in each…",
  split: "The stock splits, and the share count changes first…",
  ask: "Asking both pools for $20,000 more…",
  price: "The new price of a share is on its way…",
  compare: "Asking again, now that both numbers are right…",
};

/** The receipts of a split as a table. Each transaction is for both pools. */
export function linesSplit(frames: readonly Frame[]): Line[] {
  const [lent, more] = [`Lent ${dollars(TOKENS.ask)}`, `Lent ${dollars(TOKENS.more)}`];
  const rows: [title: string, step: Frame["step"], plain: string, vault: string][] = [
    ["Borrow", "opened", "Loan", "Loan"],
    ["The split is announced", "announced", "", "Announcement"],
    ["The share count changes", "changed", "8 shares", "8 shares"],
    [`Somebody asks for ${dollars(TOKENS.ask)}`, "struck", lent, "Refused, no price"],
    ["The price changes", "followed", `$${TOKENS.after}`, `$${TOKENS.after}`],
    ["SplitProof checks both", "reopened", "", "Open again"],
    ["The same request again", "retried", "Refused, not enough stock", "Refused, not enough stock"],
    [`An ordinary loan of ${dollars(TOKENS.more)}`, "lent", "Refused, not enough stock", more],
  ];
  return rows.flatMap(([title, step, plain, vault]) => {
    const hash = frames.find((one) => one.step === step)?.hash;
    const cell = (name: string): Receipt[] => (hash && name ? [{ hash, name }] : []);
    return hash ? [{ title, plain: cell(plain), vault: cell(vault) }] : [];
  });
}
