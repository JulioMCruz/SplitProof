// One run of the demo, moment by moment. The page draws it. `npm run record` saves one.

import type { Outcome, SplitKind, View } from "./stage.ts";

/** The moments of a run, in order. Each one has its place on the timeline. */
export const STEPS = [
  "opened",
  "announced",
  "held",
  "effective",
  "published",
  "struck",
  "reopened",
  "done",
  "lent",
] as const;
export type Step = (typeof STEPS)[number];

/** The ordinary loan asked for at the end, in dollars. */
export const MORE = 500;

/** What a pool says about its loan, in dollars. `value` is `null` while it has no price. */
export type Reading = { value: number | null; debt: number };

export type Frame = {
  step: Step;
  sharesPerToken: number;
  sharePrice: number;
  plain: Reading;
  guarded: Reading;
  /** The transaction behind this moment. Two of them happen by the ledger's clock alone. */
  hash?: string;
};

export type Run = {
  kind: SplitKind;
  frames: Frame[];
  first: Outcome | null;
  second: Outcome | null;
  /** The ordinary loan at the end. */
  third: Outcome | null;
};

export function frame(step: Step, view: View, hash?: string): Frame {
  const reading = (id: "plain" | "guarded"): Reading => {
    const { price, collateral, debt } = view[id];
    return { value: price === null ? null : cents(price * collateral), debt: cents(debt) };
  };
  return {
    step,
    sharesPerToken: view.sharesPerToken,
    sharePrice: view.sharePrice,
    plain: reading("plain"),
    guarded: reading("guarded"),
    ...(hash && { hash }),
  };
}

const cents = (value: number) => Math.round(value * 100) / 100;
