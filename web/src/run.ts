// One run of the demo, step by step. The page, the terminal and the recorder all take the same steps.

import {
  AFTER,
  BEFORE,
  TOKENS,
  announce,
  borrow,
  changeOne,
  changeOther,
  open,
  reopen,
  strike,
  type Outcome,
  type Pool,
  type Scene,
  type Story,
  type View,
  type Visitor,
} from "./stage.ts";

/** Every step is one transaction. */
const STEPS = [
  "opened",
  "announced",
  "changed",
  "struck",
  "followed",
  "reopened",
  "retried",
  "lent",
] as const;
export type Step = (typeof STEPS)[number];
/** Nobody announces a crash, and there is no share count to check. */
const CRASH_STEPS: readonly Step[] = ["opened", "changed", "struck", "followed", "retried"];
export const stepsOf = (story: Story): readonly Step[] =>
  story === "crash" ? CRASH_STEPS : STEPS;

/** What the borrower tries to take while its stock looks eight times more valuable, in dollars. */
export const GRAB = 20_000;
/** The ordinary loan asked for at the end. */
export const MORE = 500;

/** What a pool says about its loan, in dollars. `value` is `null` while it has no price. */
export type Reading = { value: number | null; debt: number };

export type Frame = {
  step: Step;
  sharesPerToken: number;
  sharePrice: number;
  /** The transaction behind this step. */
  hash: string;
  /** What each pool answered, when the step asked them for something. */
  outcome?: Outcome;
} & Record<Pool, Reading>;

export type Run = { story: Story; frames: Frame[] };

/** Send the transaction of one step. */
export async function take(
  step: Step,
  visitor: Visitor,
  story: Story,
  scene?: Scene,
): Promise<{ hash: string; outcome?: Outcome }> {
  const asked = async (request: ReturnType<typeof strike>) => {
    const { hash, value } = await request;
    return { hash, outcome: value };
  };
  switch (step) {
    case "opened":
      return open(visitor, story);
    case "announced":
      return announce(visitor);
    case "changed":
      return changeOne(visitor);
    case "followed":
      return changeOther(visitor);
    case "reopened":
      if (!scene) throw new Error("Open the loans first.");
      return reopen(visitor, scene);
    case "struck":
    case "retried":
      return asked(strike(visitor));
    case "lent":
      return asked(borrow(visitor, MORE));
  }
}

export function frame(step: Step, view: View, sent: { hash: string; outcome?: Outcome }): Frame {
  const reading = (pool: Pool): Reading => {
    const { price, collateral, debt } = view[pool];
    return { value: price === null ? null : cents(price * collateral), debt: cents(debt) };
  };
  return {
    step,
    sharesPerToken: view.sharesPerToken,
    sharePrice: view.sharePrice,
    careful: reading("careful"),
    guarded: reading("guarded"),
    hash: sent.hash,
    ...(sent.outcome && { outcome: sent.outcome }),
  };
}

export const since = (step: Step, now: Frame) => STEPS.indexOf(now.step) >= STEPS.indexOf(step);

/** The shares the tokens really stand for, and what they are really worth. */
export function real(now: Frame, story: Story): { shares: number; value: number } {
  if (story === "crash") return { shares: TOKENS, value: TOKENS * now.sharePrice };
  const { price, shares } = since("changed", now) ? AFTER : BEFORE;
  return { shares: TOKENS * shares, value: TOKENS * shares * price };
}

/** Is it time to say what each pool is left with? */
export const settled = (pool: Pool, now: Frame, story: Story) =>
  since(pool === "careful" || story === "crash" ? "followed" : "reopened", now);

/** Did this pool act on the wrong value? In a crash the mistake is not to act on the right one. */
export const erred = (pool: Pool, { story, frames }: Run) => {
  const mistake = story === "crash" ? "no-price" : "went-through";
  return frames.some(({ step, outcome }) => step === "struck" && outcome?.[pool] === mistake);
};

/**
 * What the mistake leaves behind, in dollars: what a pool lent beyond what the stock is worth, the
 * most that a borrower can lose when a healthy loan is sold off, or a loan that nobody can liquidate.
 */
export function lost(pool: Pool, now: Frame, run: Run): number {
  if (!erred(pool, run)) return 0;
  const [stock, loan] = [real(now, run.story).value, now[pool].debt];
  if (run.story === "crash") return loan;
  return run.story === "count-first" ? loan - stock : stock - loan;
}

const cents = (value: number) => Math.round(value * 100) / 100;
