// The stock tokens in one Stellar account, counted in shares. A token can stand for more than one share:
// since SanDisk split 8 for 1, one SNDK token stands for 8. A wallet shows tokens only.

import { STOCK_ISSUER } from "./issuers.ts";
import type { Balance } from "./statement.ts";
import { STOCKS, fromRegistry, fromSplitProof, type Count, type Stock } from "./stocks.ts";

export type Holding = {
  stock: Stock;
  tokens: number;
  /** Shares in one token now, and what the next change makes of it, or `null` when none is announced. */
  each: number;
  next: { each: number; at: number } | null;
  /** What one token is worth in dollars, or `null` while SplitProof gives no price. */
  worth: number | null;
  /** Registry confirmation and oracle price, in Unix seconds. */
  checkedAt: number;
  pricedAt: number | null;
};

/** The stock tokens among the balances of an account, largest number first. An empty line is left out. */
export const stocksIn = (balances: Balance[]) =>
  STOCKS.flatMap((stock, index) => {
    const line = balances.find(
      ({ asset_code, asset_issuer }) => asset_code === stock.symbol && asset_issuer === STOCK_ISSUER,
    );
    const tokens = Number(line?.balance ?? 0);
    return tokens > 0 ? [{ stock, index, tokens }] : [];
  }).sort((a, b) => b.tokens - a.tokens);

/** A change that is announced for later than `now`, in milliseconds. */
export function announced(count: Count, now = Date.now()): Holding["next"] {
  const at = count.effectiveAt * 1000;
  return count.next !== count.now && at > now ? { each: Number(count.next) / 1e18, at } : null;
}

export async function holdings(balances: Balance[]): Promise<Holding[]> {
  const found = stocksIn(balances);
  if (found.length === 0) return [];
  const [counts, values] = await Promise.all([
    fromRegistry(),
    fromSplitProof(found.map(({ stock }) => stock)),
  ]);
  return found.map(({ stock, index, tokens }, place) => {
    const count = counts[index]!;
    return {
      stock,
      tokens,
      each: Number(count.now) / 1e18,
      next: announced(count),
      checkedAt: count.checkedAt,
      pricedAt: values[place]?.time ?? null,
      worth: values[place]?.dollars ?? null,
    };
  });
}
