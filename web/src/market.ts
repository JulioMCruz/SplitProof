// What people borrow against these same stock tokens on Robinhood Chain: `npm run market`.
// Reads Morpho's public data and changes nothing.

import { STOCKS } from "./stocks.ts";

const MORPHO = "https://api.morpho.org/graphql";
const ROBINHOOD_CHAIN = 4663;
const PAGE = 100;
const QUERY = `query ($chains: [Int!], $skip: Int) {
  markets(first: ${PAGE}, skip: $skip, where: { chainId_in: $chains }) {
    items { collateralAsset { address } state { borrowAssetsUsd } }
  }
}`;

type Market = {
  collateralAsset: { address: string } | null;
  state: { borrowAssetsUsd: number | null } | null;
};

async function markets(skip = 0): Promise<Market[]> {
  const response = await fetch(MORPHO, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { chains: [ROBINHOOD_CHAIN], skip } }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Morpho answered ${response.status}.`);
  const { items } = ((await response.json()) as { data: { markets: { items: Market[] } } }).data.markets;
  return items.length < PAGE ? items : [...items, ...(await markets(skip + PAGE))];
}

const symbols = new Map(STOCKS.map(({ origin, symbol }) => [origin.toLowerCase(), symbol]));
const totals = new Map<string, number>();
let open = 0;
for (const { collateralAsset, state } of await markets()) {
  const symbol = symbols.get(collateralAsset?.address.toLowerCase() ?? "");
  const borrowed = state?.borrowAssetsUsd ?? 0;
  if (!symbol || borrowed < 1) continue;
  totals.set(symbol, (totals.get(symbol) ?? 0) + borrowed);
  open++;
}
const dollars = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`;
for (const [symbol, value] of [...totals].sort(([, a], [, b]) => b - a)) {
  console.log(`${symbol.padEnd(6)}${dollars(value).padStart(12)}`);
}
const all = [...totals.values()].reduce((sum, value) => sum + value, 0);
console.log(`\n${dollars(all)} borrowed on Morpho against ${totals.size} of the ${STOCKS.length} stocks, in ${open} markets.`);
