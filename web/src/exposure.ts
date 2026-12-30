import { TOKENS } from "./home-split.ts";
import { money } from "./shares-words.ts";
import { others, type Night } from "./statement.ts";
import type { Holding } from "./holdings.ts";

export function paymentCounts(nights: Night[]) {
  const review = others(nights).length;
  return { matched: nights.length - review, review };
}

export function exposure(held: Holding[]) {
  return {
    adjusted: held.filter(({ each }) => each !== 1).length,
    pending: held.filter(({ next }) => next !== null).length,
    unpriced: held.filter(({ worth }) => worth === null).length,
  };
}

export function scenario(order: "count" | "price" | "both") {
  const shares = TOKENS.many * (order === "price" ? 1 : TOKENS.shares);
  const price = order === "count" ? TOKENS.before : TOKENS.after;
  return {
    formula: `${shares} shares × ${money(price)} per share`,
    apparent: money(shares * price),
    guarded: order === "both" ? money(shares * price) : "Paused",
    plain: order === "count" ? "Lends $20,000 more against an inflated value."
      : order === "price" ? "Starts an auction on a healthy loan." : "Any excess debt from the earlier loan remains.",
    action: order === "count" ? "Refuses $20,000 until the price updates."
      : order === "price" ? "Blocks the auction until the share count updates." : "Refuses $20,000 again and lends $500.",
  };
}
