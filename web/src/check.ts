// Compares the registry on testnet with Robinhood Chain, stock by stock: `npm run stocks`. It needs no
// key. Then it multiplies the registry's count by the price of one share, and compares that with what
// Robinhood says a whole token is worth. With `--reports` it prints what a reporter has to say
// instead, for scripts/report.sh.

import { STOCKS, fromRegistry, fromRobinhoodChain, isOne, shares } from "./stocks.ts";

/** https://docs.robinhood.com/chain/stock-token-apis/ */
const PRICES = "https://api.robinhood.com/rhj/prices";

type Quote = { bid: string; tokenBid: string };

/** The bid for one share and for one token, from the same answer. */
async function quotes(): Promise<Quote[]> {
  const all: Quote[] = [];
  for (let start = 0; start < STOCKS.length; start += 8) {
    const batch = STOCKS.slice(start, start + 8).map(async ({ symbol }) => {
      const response = await fetch(`${PRICES}/${symbol}`, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`The price of ${symbol} answered ${response.status}.`);
      return ((await response.json()) as { quotes: Quote[] }).quotes[0]!;
    });
    all.push(...(await Promise.all(batch)));
  }
  return all;
}

const origin = await fromRobinhoodChain();

if (process.argv.includes("--reports")) {
  const reports = STOCKS.map(({ stellar, origin: address }, index) => {
    const { now, next, effectiveAt } = origin[index]!;
    const count = {
      before: String(now),
      after: String(next),
      effective_at: effectiveAt,
      origin: `eip155:4663/erc20:${address}`,
    };
    return { token: stellar, count };
  });
  console.log(JSON.stringify(reports));
} else {
  const [registry, prices] = await Promise.all([fromRegistry(), quotes()]);
  let different = 0;
  let furthest = 0;
  const line = (cells: string[]) =>
    console.log(cells.map((cell, index) => (index ? cell.padStart(17) : cell.padEnd(6))).join(""));
  line(["", "Robinhood Chain", "Registry", "One share", "x registry", "One token"]);
  STOCKS.forEach(({ symbol }, index) => {
    const [there, here, quote] = [origin[index]!, registry[index]!, prices[index]!];
    const same =
      there.now === here.now && there.next === here.next && there.effectiveAt === here.effectiveAt;
    if (!same) different++;
    const [share, token] = [Number(quote.bid), Number(quote.tokenBid)];
    const ours = share * shares(here.now);
    furthest = Math.max(furthest, Math.abs(ours / token - 1));
    const counts = [String(shares(there.now)), same ? String(shares(here.now)) : "DIFFERENT"];
    line([symbol, ...counts, ...[share, ours, token].map((value) => `$${value.toFixed(2)}`)]);
  });
  const moved = origin.filter((count) => !isOne(count)).length;
  console.log(`\n${moved} of ${STOCKS.length} stand for something other than one share.`);
  console.log(different ? `${different} differ.` : "The registry says the same about all of them.");
  const agree = furthest < 0.0001;
  console.log(
    agree
      ? "One share x registry is what Robinhood quotes for one token, for all of them."
      : `One share x registry is up to ${(100 * furthest).toFixed(2)}% away from Robinhood's token price.`,
  );
  if (different || !agree) process.exitCode = 1;
}
