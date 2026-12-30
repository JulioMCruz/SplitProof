// What both pools answered to the same request, in one transaction, read again from Stellar's history. It keeps a
// hash of what each call returned, so an answer saved in `answers.json` can be compared with it at any time.
// The page and `npm run verify` use it. It signs nothing.

import { hash, scValToNative, xdr } from "@stellar/stellar-sdk";
import saved from "./answers.json" with { type: "json" };
import { RESULTS, type Found, type Result } from "./home-words.ts";
import splits from "./recorded.json" with { type: "json" };
import type { Frame } from "./run.ts";
import { answer, patiently, type Answer, type Outcome, type Pool } from "./stage.ts";

const HORIZON = "https://horizon-testnet.stellar.org";

/** The steps that ask both pools for something. */
export const asked = (["count-first", "price-first", "crash"] as const).flatMap((story) =>
  (splits.runs[story].frames as Frame[]).flatMap(({ step, hash, outcome }) => (outcome ? [{ story, step, hash, outcome }] : [])),
);

/** What the saved answer of a transaction says about each pool, and whether it is the one behind `result`, from
 * Stellar's history. */
export function decided(transaction: string, result: string): { kept: boolean; outcome: Outcome } {
  const kept = (saved as Record<string, string>)[transaction];
  if (!kept) throw new Error(`There is no saved answer for ${transaction}.`);
  const { returnValue } = xdr.InvokeHostFunctionSuccessPreImage.fromXDR(kept, "base64");
  const { careful, guarded } = scValToNative(returnValue) as Record<keyof Outcome, number>;
  const bytes = Uint8Array.from(atob(kept), (one) => one.charCodeAt(0));
  const hex = [...hash(bytes as Parameters<typeof hash>[0])].map((one) => one.toString(16).padStart(2, "0")).join("");
  return {
    kept: JSON.stringify(xdr.TransactionResult.fromXDR(result, "base64")).includes(`"success":"${hex}"`),
    outcome: { careful: answer(careful), guarded: answer(guarded) },
  };
}

/** The requests that the page tells, and what a pool did if it said yes. */
const ASKS = {
  asks: { story: "count-first", step: "struck", yes: "Lent $20,000" },
  again: { story: "count-first", step: "lent", yes: "Lent $500" },
  offer: { story: "price-first", step: "struck", yes: "Auction started" },
  falls: { story: "crash", step: "struck", yes: "Auction started" },
} as const;
type Ask = keyof typeof ASKS;
type Told = `${Ask}-${"plain" | "vault"}`;

const inWords = (said: Answer, yes: string) =>
  said === "went-through" ? yes : said === "no-price" ? "Refused, no price" : said === "not-enough-collateral" ? "Refused, not enough stock" : "Refused";

/** What each pool answered to one request, and whether it is what the page says. */
export function toldOf(ask: Ask, { kept, outcome }: ReturnType<typeof decided>): Record<"plain" | "vault", Found> {
  const of = (side: "plain" | "vault", pool: Pool) => {
    const found = kept ? inWords(outcome[pool], ASKS[ask].yes) : "Another answer";
    return { right: found === RESULTS[`${ask}-${side}` as Told], found };
  };
  return { plain: of("plain", "careful"), vault: of("vault", "guarded") };
}

/** The receipt of each request, from Stellar's history. */
export function answersNow(): Record<Told, Promise<Found>> {
  const found = Object.entries(ASKS).flatMap(([name, { story, step }]) => {
    const ask = name as Ask;
    const { hash } = asked.find((one) => one.story === story && one.step === step)!;
    const told = patiently(async () => {
      const answer = await fetch(`${HORIZON}/transactions/${hash}`);
      if (!answer.ok) throw new Error(`Stellar's history answered ${answer.status} for ${hash}.`);
      return toldOf(ask, decided(hash, (await answer.json()).result_xdr));
    });
    return (["plain", "vault"] as const).map((side) => [`${ask}-${side}`, told.then((both) => both[side])]);
  });
  return Object.fromEntries(found) as Record<Told, Promise<Found>> satisfies Partial<Record<Result, Promise<Found>>>;
}
