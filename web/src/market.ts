// What people borrow against these same stock tokens on Robinhood Chain: `npm run market`.
// Reads Morpho's public data and changes nothing.

import { debt, demand, loansByAsset, usd, type Market } from "./demand.ts";
import { STOCK_ISSUER } from "./issuers.ts";
import { fromRobinhoodChain, fromSplitProof, STOCKS } from "./stocks.ts";

const MORPHO = "https://api.morpho.org/graphql";
const ROBINHOOD_CHAIN = 4663;
const PAGE = 100;
const QUERY = `query ($chains: [Int!], $skip: Int) {
  markets(first: ${PAGE}, skip: $skip, where: { chainId_in: $chains }) {
    items { marketId collateralAsset { address } state { borrowAssetsUsd } }
  }
}`;


async function markets(skip = 0): Promise<Market[]> {
  const response = await fetch(MORPHO, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { chains: [ROBINHOOD_CHAIN], skip } }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Morpho answered ${response.status}.`);
  const body = await response.json() as { errors?: unknown[]; data?: { markets: { items: Market[] } } };
  if (body.errors?.length || !body.data?.markets?.items || skip >= 10_000) throw new Error("Incomplete Morpho response");
  const { items } = body.data.markets;
  return items.length < PAGE ? items : [...items, ...(await markets(skip + PAGE))];
}

const since = new Date().toISOString();
const loans = loansByAsset(await markets(), STOCKS);
if (!process.argv.includes("--json")) {
  const totals = [...loans].map(([symbol, items]) => ({ symbol, value: items.reduce((n, i) => n + i.usd, 0), count: items.length }));
  for (const { symbol, value } of totals.sort((a, b) => b.value - a.value)) console.log(symbol.padEnd(7), usd(value));
  console.log(usd(totals.reduce((n, t) => n + t.value, 0)), "borrowed on Morpho against", totals.length,
    "of the", STOCKS.length, "stocks, in", totals.reduce((n, t) => n + t.count, 0), "markets.");
} else {
  const active = STOCKS.filter(stock => loans.has(stock.symbol));
  const horizon = "https://horizon.stellar.org/assets?asset_issuer=" + STOCK_ISSUER + "&limit=200";
  const [response, counts, prices] = await Promise.all([
    fetch(horizon, { signal: AbortSignal.timeout(20_000) }), fromRobinhoodChain(), fromSplitProof(active),
  ]);
  if (!response.ok || active.length === 0) throw new Error("No complete market snapshot");
  type Holding = { contract_id: string; num_contracts: number; contracts_amount: string };
  const { _embedded: { records } } = await response.json() as { _embedded: { records: Holding[] } };
  const rows = active.map((stock, i) => {
    const holding = records.find(asset => asset.contract_id === stock.stellar);
    if (!holding) throw new Error("Missing Stellar asset " + stock.symbol);
    return {
      ...stock, loans: loans.get(stock.symbol)!, multiplier: String(counts[STOCKS.indexOf(stock)]!.now),
      priced: prices[i] != null, contractBalances: holding.num_contracts, tokensInContracts: holding.contracts_amount,
    };
  }).sort((a, b) => debt(b) - debt(a));
  console.log(JSON.stringify({ since, until: new Date().toISOString(), horizon, source: MORPHO,
    chainId: ROBINHOOD_CHAIN, sampleSize: STOCKS.length, summary: demand(rows), rows }, null, 2));
}
