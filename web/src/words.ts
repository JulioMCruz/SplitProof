// What each step says, on the page and in the terminal.

import { GRAB, MORE, erred, lost, real, settled, type Frame, type Run, type Step } from "./run.ts";
import { AFTER, BEFORE, CRASH, type Answer, type Pool, type Story } from "./stage.ts";

/** Whole dollars. */
export const usd = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`;
/** Dollars and cents, for the price of one share. */
export const price = (value: number) =>
  value.toLocaleString("en-US", { style: "currency", currency: "USD" });

const byStory = (priceFirst: string, countFirst: string, crash: string) => (story: Story) =>
  ({ "price-first": priceFirst, "count-first": countFirst, crash })[story];
const always = (words: string) => () => words;
const inSplit = (words: string, crash: string) => byStory(words, words, crash);

export const NAME: Record<Pool, (story: Story) => string> = {
  careful: inSplit("Without SplitProof", "With a price guard"),
  guarded: always("With SplitProof"),
};

/** How each pool gets its price. */
export const HOW: Record<Pool, (story: Story) => string> = {
  careful: inSplit("Latest price × latest share count", "Stops when the value jumps more than 20%"),
  guarded: inSplit("Waits until price and share count match", "Only waits when there is a split"),
};

export const TITLE: Record<Step, (story: Story) => string> = {
  opened: always("Both loans open"),
  announced: always("Split announced"),
  changed: byStory("The price changes", "The share count changes", "The stock crashes"),
  struck: byStory(
    "Someone tries to liquidate",
    `The borrower asks for ${usd(GRAB)}`,
    "Someone tries to liquidate",
  ),
  followed: byStory("The share count follows", "The price follows", "The price keeps falling"),
  reopened: always("SplitProof checks the sum"),
  retried: always("They try again"),
  lent: always(`The borrower asks for ${usd(MORE)} more`),
};

/** How much a token seems to be worth when the new share count meets the old price. */
const TOO_HIGH = (BEFORE.price / AFTER.price).toFixed(1);

const UNEXPECTED = "The pools gave an unexpected answer. The run log shows what each one said.";

/** One sentence for what just happened. */
export function sentence(now: Frame, run: Run): string {
  const { story } = run;
  if (story === "crash") return crashSentence(now);
  const { careful, guarded } = now.outcome ?? {};
  const priceFirst = story === "price-first";
  switch (now.step) {
    case "opened":
      return `Each pool lent ${usd(now.guarded.debt)} against 10 SanDisk tokens, worth ${usd(real(now, story).value)}.`;
    case "announced":
      return `SanDisk announced that one share will become eight. SplitProof noted the price: ${price(now.sharePrice)}.`;
    case "changed":
      return priceFirst
        ? `The market trades the new shares, at ${price(now.sharePrice)}. A token still counts as one share.`
        : `A token now counts as eight shares. The price feed repeats the old ${price(now.sharePrice)}.`;
    case "struck":
      if (careful !== "went-through" || guarded !== "no-price") return UNEXPECTED;
      return priceFirst
        ? "Someone tried to liquidate both loans. Only the pool without SplitProof did it."
        : `The borrower asked both for ${usd(GRAB)}. Only the pool without SplitProof lent it.`;
    case "followed":
      return priceFirst
        ? "Now a token counts as eight shares too. But that healthy loan is already up for sale."
        : `The new price is out: ${price(now.sharePrice)}. But the $20,000 is already gone.`;
    case "reopened": {
      const token = AFTER.shares * now.sharePrice;
      return `The contract checked the sum: ${AFTER.shares} × ${price(now.sharePrice)} is ${usd(token)} a token, close to the ${usd(BEFORE.price)} before.`;
    }
    case "retried":
      if (guarded === "healthy-loan") return "They tried again. Refused: the loan is healthy.";
      if (guarded === "not-enough-collateral") {
        return `They asked again. Refused: ${usd(real(now, story).value)} of stock does not cover it.`;
      }
      return UNEXPECTED;
    case "lent":
      if (careful === "went-through" || guarded !== "went-through") return UNEXPECTED;
      return priceFirst
        ? "Without SplitProof, that healthy loan is still up for sale, even with the right price back."
        : `Without SplitProof, ${usd(lost("careful", now, run))} is still missing, even with the right price back.`;
  }
}

function crashSentence(now: Frame): string {
  const { careful, guarded } = now.outcome ?? {};
  switch (now.step) {
    case "opened":
      return `Each pool lent ${usd(now.guarded.debt)} against 10 IBM tokens, worth ${usd(real(now, "crash").value)}.`;
    case "changed": {
      const fall = Math.round(100 - (100 * CRASH.open) / CRASH.before);
      return `On July 14, 2026, IBM opened ${fall}% lower, at ${price(now.sharePrice)}. There was no split.`;
    }
    case "struck":
      if (careful !== "no-price" || guarded !== "went-through") return UNEXPECTED;
      return "The stock backs too little of the loan now. Only the pool with SplitProof could liquidate it.";
    case "followed":
      return `By July 22 a share cost ${price(now.sharePrice)}. IBM was not back within the guard's 20% until August 4.`;
    case "retried":
      if (careful !== "no-price" || guarded !== "in-liquidation") return UNEXPECTED;
      return "They tried again. The guard still takes the crash for a wrong price.";
    default:
      return UNEXPECTED;
  }
}

const REFUSED: Record<Exclude<Answer, "went-through">, string> = {
  "no-price": "Refused, no price",
  "healthy-loan": "Refused, the loan is healthy",
  "not-enough-collateral": "Refused, not enough stock",
  "in-liquidation": "Refused, in liquidation",
  other: "Refused",
};

/** What one pool did at one step, in a few words. */
export function said(pool: Pool, now: Frame, run: Run): string {
  const { story } = run;
  const answer = now.outcome?.[pool];
  if (answer === "went-through") {
    if (now.step === "lent") return `Lent ${usd(MORE)}`;
    return story === "count-first" ? `Lent ${usd(GRAB)}` : "Liquidation started";
  }
  if (story === "crash" && answer === "in-liquidation") return "Already in liquidation";
  if (answer) return REFUSED[answer];
  const { value } = now[pool];
  if (value === null) return "On hold";
  if (settled(pool, now, story) && erred(pool, run)) {
    return story === "price-first" ? "Still in liquidation" : `Short ${usd(lost(pool, now, run))}`;
  }
  return `Stock worth ${usd(value)}`;
}

/** What each pool is left with. A right price does not undo a mistake. */
export function ending(pool: Pool, now: Frame, run: Run) {
  const { value } = real(now, run.story);
  const [stock, loan] = [usd(value), usd(now[pool].debt)];
  const wrong = erred(pool, run);
  const amount = usd(lost(pool, now, run));
  const reopened = now.step === "lent" ? `Safely lent ${usd(MORE)} more.` : "Open again.";
  if (run.story === "crash") {
    return {
      wrong,
      amount,
      unit: "stuck",
      count: wrong ? `Waits for a price near ${price(CRASH.before)}` : "10 of 10 shares counted",
      sum: `${stock} of stock, ${loan} loan`,
      verdict: wrong
        ? "The guard blocks everyone from liquidating it."
        : `Liquidation started with ${usd(10 * CRASH.open)} of stock behind the loan.`,
    };
  }
  if (run.story === "count-first") {
    const missing = Math.round(100 - (100 * value) / now[pool].debt);
    return {
      wrong,
      amount,
      unit: "short",
      count: wrong
        ? `Not yellow: the ${missing}% of the loan not covered`
        : "The stock covers the whole loan",
      sum: `Lent ${loan} against ${stock} of stock`,
      verdict: wrong
        ? `Lent ${usd(GRAB)} more on stock valued ${TOO_HIGH} times too high.`
        : `Refused the ${usd(GRAB)}. ${reopened}`,
    };
  }
  return {
    wrong,
    amount,
    unit: "at risk",
    count: wrong ? "Not yellow: all 80 shares, up for sale" : "All 80 shares stay with the borrower",
    sum: wrong ? `${stock} of stock minus the ${loan} loan` : `${stock} of stock, ${loan} loan`,
    verdict: wrong
      ? "Liquidating a healthy loan. The borrower can lose this."
      : `Refused to liquidate it. ${reopened}`,
  };
}

/** Whether both pools did what the story says. */
export const asExpected = (run: Run) =>
  run.frames.every((now) => sentence(now, run) !== UNEXPECTED);
