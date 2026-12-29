// What the home page shows and says about a stock that really crashes: the same loan in two pools. One has a
// pause, which gives no price after a jump of 20%, and the other has SplitProof. No page here, so the tests
// can read it too.

import type { Receipt, Side } from "./fund.ts";
import type { Card, Line } from "./home-words.ts";
import type { Frame } from "./run.ts";

export const PAUSE_STEPS = ["borrow", "fall", "sell", "low", "compare"] as const;
export type PauseStep = (typeof PAUSE_STEPS)[number];
/** The transaction behind each step. */
const SENT: Record<PauseStep, Frame["step"]> = {
  borrow: "opened",
  fall: "changed",
  sell: "struck",
  low: "followed",
  compare: "retried",
};
/** What a share of IBM cost before July 14, 2026, when that day began, and on July 22. No split. */
export const IBM = { many: 10, before: 290.23, open: 226.37, low: 205.77, loan: 1_900, pause: 20 };

const dollars = (amount: number) => `$${Math.round(amount).toLocaleString("en-US")}`;
const POOL = { plain: "careful", vault: "guarded" } as const;
/** How much lower the day began, in percent. */
export const FELL = Math.round(100 - (100 * IBM.open) / IBM.before);

export const reachedPause = (frames: readonly Frame[]): PauseStep | null =>
  PAUSE_STEPS.findLast((one) => frames.some(({ step }) => step === SENT[one])) ?? null;

/** Dollars of the loan that nobody can liquidate, because the pool has no price. */
export function stuck(side: Side, frames: readonly Frame[]): number {
  const { value, debt } = frames.at(-1)![POOL[side]];
  return value === null ? debt : 0;
}

/** Whether each pool did what the page says about it. */
export function pauseAsTold(frames: readonly Frame[]): boolean {
  const said = (step: PauseStep, side: Side) => frames.find((one) => one.step === SENT[step])?.outcome?.[POOL[side]];
  return (
    said("sell", "plain") === "no-price" &&
    said("sell", "vault") === "went-through" &&
    said("compare", "plain") === "no-price" &&
    said("compare", "vault") === "in-liquidation"
  );
}

/** What the stock is worth at one step, and the loan on it. */
function cover(side: Side, step: PauseStep | null, frames: readonly Frame[]) {
  const now = step && frames.find((one) => one.step === SENT[step]);
  const share = !step || step === "borrow" ? IBM.before : step === "fall" || step === "sell" ? IBM.open : IBM.low;
  return { stock: IBM.many * share, loan: now ? now[POOL[side]].debt : 0, square: 250 };
}

/** One pool at one step. */
export function cardPause(side: Side, step: PauseStep | null, frames: readonly Frame[]): Card {
  const plain = side === "plain";
  const now = cover(side, step, frames);
  const early = step === null || step === "borrow";
  const why = plain
    ? "IBM was not back within 20% until August 4, three weeks later"
    : "Nobody announced a split, so SplitProof passes the price on";
  const drawing = `Stock worth ${dollars(now.stock)}, and a loan of ${dollars(now.loan)}.`;
  const card = { why: early ? "" : why, drawing, paid: false, half: false, sold: false, final: false, cover: now };
  switch (step) {
    default:
      return { number: dollars(now.stock), unit: step ? `of stock, and a loan of ${dollars(now.loan)}` : "of stock to start with", ...card };
    case "fall":
      if (plain) return { number: "No price", unit: `It takes a jump of ${IBM.pause}% for a mistake`, ...card };
      return { number: `$${IBM.open}`, unit: `a share, down from $${IBM.before}`, ...card };
    case "sell":
      if (plain) return { number: "Refused", unit: "No price, so nobody can sell the loan", ...card };
      return { number: "For sale", unit: `with ${dollars(now.stock)} of stock behind the loan`, ...card };
    case "low":
      if (plain) return { number: "No price", unit: `while the stock goes on falling, to $${IBM.low}`, ...card };
      return { number: "For sale", unit: "since the first day", ...card };
    case "compare": {
      const unit = plain ? "stuck, until the price is back or a person steps in" : "stuck. The sale began at once";
      return { number: dollars(stuck(side, frames)), unit, ...card, final: true };
    }
  }
}

/** One sentence for the step on screen. */
export function sentencePause(step: PauseStep | null, frames: readonly Frame[]): string {
  switch (step) {
    default:
      return "The same 10 IBM tokens go into both.";
    case "borrow":
      return `The same loan in both: ${dollars(IBM.loan)} on 10 IBM tokens.`;
    case "fall":
      return `On July 14, 2026, IBM opened ${FELL}% lower. There was no split.`;
    case "sell":
      return "Somebody tries to sell both loans, to protect the lenders.";
    case "low":
      return `By July 22, a share cost $${IBM.low}.`;
    case "compare":
      return `It was a real crash. The pause leaves ${dollars(stuck("plain", frames))} stuck. With SplitProof, the sale starts at once.`;
  }
}

/** What is going on while the next step is on its way. */
export const DOING_PAUSE: Record<PauseStep, string> = {
  borrow: "Opening two pools, with the same $1,900 loan in each…",
  fall: `IBM falls ${FELL}%, and there is no split…`,
  sell: "Selling both loans…",
  low: "The stock goes on falling…",
  compare: "Trying to sell both loans again…",
};

/** The receipts of a crash as a table. Each transaction is for both pools. */
export function linesPause(frames: readonly Frame[]): Line[] {
  const rows: [title: string, step: Frame["step"], plain: string, vault: string][] = [
    ["Borrow", "opened", "Loan", "Loan"],
    [`IBM opens ${FELL}% lower`, "changed", `$${IBM.open}`, `$${IBM.open}`],
    ["Somebody tries to sell the loan", "struck", "Refused, no price", "Auction started"],
    ["It goes on falling", "followed", `$${IBM.low}`, `$${IBM.low}`],
    ["Somebody tries again", "retried", "Refused, no price", "Already for sale"],
  ];
  return rows.flatMap(([title, step, plain, vault]) => {
    const hash = frames.find((one) => one.step === step)?.hash;
    const cell = (name: string): Receipt[] => (hash ? [{ hash, name }] : []);
    return hash ? [{ title, plain: cell(plain), vault: cell(vault) }] : [];
  });
}
