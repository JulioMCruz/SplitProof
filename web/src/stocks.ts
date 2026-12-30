// The 47 stock tokens that live on Robinhood Chain and also trade on Stellar, and how many shares one
// token of each stands for: as written on Robinhood Chain, and as copied to the registry on testnet.

import { Address, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { STOCK_ISSUER } from "./issuers.ts";
import { STATUS, UNIT, patiently, read, shares, type Status } from "./stage.ts";
import list from "./stocks.json" with { type: "json" };

export const REGISTRY = deployment.registry;
/** A SplitProof between that registry and prices of today, what it reads, and a pool that reads it. */
export const LIVE = deployment.live;
export const ROBINHOOD_RPC = "https://rpc.mainnet.chain.robinhood.com";
/** What every ERC-8056 token answers: `uiMultiplier()`, `newUIMultiplier()` and `effectiveAt()`. */
const CALLS = ["0xa60bf13d", "0xdc767007", "0x97a4064f"];

export type Stock = {
  symbol: string;
  name: string;
  /** Its contract on Stellar's main network, and on Robinhood Chain. */
  stellar: string;
  origin: string;
};
export const STOCKS: Stock[] = list;
/** The test stock in that pool. It stands for as many shares as the real SanDisk token. */
export const STAND_IN: Stock = {
  ...STOCKS.find(({ symbol }) => symbol === "SNDK")!,
  stellar: LIVE.stock,
};

/** Shares per token have 18 decimals, and dates are in seconds. */
export type Count = { now: bigint; next: bigint; effectiveAt: number };

export async function fromRegistry(stocks = STOCKS, registry = REGISTRY): Promise<(Count & { checkedAt: number })[]> {
  const tokens = xdr.ScVal.scvVec(stocks.map(({ stellar }) => new Address(stellar).toScVal()));
  const infos = await patiently(() => read(registry, "share_infos", [tokens]));
  return infos.map((info: Record<string, bigint>) => ({
    now: info.multiplier,
    next: info.next_multiplier || info.multiplier,
    effectiveAt: Number(info.next_effective_at || info.effective_at),
    checkedAt: Number(info.checked_at),
  }));
}

/** The tokens that a SplitProof has listed. Dollars are not one of them. */
export async function listedStocks(oracle = LIVE.oracle): Promise<string[]> {
  const assets: [kind: string, name: string][] = await patiently(() => read(oracle, "assets", []));
  return assets.flatMap(([kind, name]) =>
    kind === "Stellar" && name !== LIVE.usdc ? [name] : [],
  );
}

const ASSETS = `https://horizon.stellar.org/assets?asset_issuer=${STOCK_ISSUER}&limit=200`;

/** How many of them a contract can hold with nobody's approval, how many are in some contract today, and
    in how many balances, and the names of the ones that do need approval. One question to a public
    server answers it for all. */
export async function inContracts(): Promise<{ open: number; held: number; balances: number; closed: string[] }> {
  const response = await fetch(ASSETS, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Stellar's main network answered ${response.status}.`);
  type Asset = { contract_id: string; num_contracts: number; flags: { auth_required: boolean } };
  const { _embedded } = (await response.json()) as { _embedded: { records: Asset[] } };
  const assets = _embedded.records.filter(({ contract_id }) =>
    STOCKS.some(({ stellar }) => stellar === contract_id),
  );
  return {
    open: assets.filter(({ flags }) => !flags.auth_required).length,
    held: assets.filter(({ num_contracts }) => num_contracts > 0).length,
    balances: assets.reduce((sum, { num_contracts }) => sum + num_contracts, 0),
    closed: assets.flatMap(({ contract_id, flags }) =>
      flags.auth_required ? [STOCKS.find(({ stellar }) => stellar === contract_id)!.symbol] : [],
    ),
  };
}

/** What one token is worth in dollars, and when. */
export type Value = { dollars: number; time: number };

/** The value of each token, or `null` while SplitProof gives no price. */
export const fromSplitProof = (stocks: Stock[]): Promise<(Value | null)[]> =>
  inBatches(stocks, async ({ stellar }) => {
    const asset = xdr.ScVal.scvVec([
      xdr.ScVal.scvSymbol("Stellar"),
      new Address(stellar).toScVal(),
    ]);
    const answer = await read(LIVE.oracle, "lastprice", [asset]);
    if (!answer) return null;
    return { dollars: Number(answer.price) / UNIT, time: Number(answer.timestamp) };
  });

/** Why SplitProof gives no price for these. The guardian lists a stock once it has a price to check. */
export async function whyNot(stocks: Stock[]): Promise<(Status | "unlisted")[]> {
  if (stocks.length === 0) return [];
  const listed = new Set(await listedStocks());
  return inBatches(stocks, async ({ stellar }) => {
    if (!listed.has(stellar)) return "unlisted";
    return STATUS[await read(LIVE.oracle, "status", [new Address(stellar).toScVal()])] ?? "no-price";
  });
}

/** https://docs.robinhood.com/chain/stock-token-apis/ */
const PRICES = "https://api.robinhood.com/rhj/prices";
export type Quote = { bid: string; tokenBid: string };

/** What Robinhood bids for one share and for one token, from the same answer. */
export const quotes = (stocks: Stock[]): Promise<Quote[]> =>
  inBatches(stocks, async ({ symbol }) => {
    const response = await fetch(`${PRICES}/${symbol}`, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`The price of ${symbol} answered ${response.status}.`);
    return ((await response.json()) as { quotes: Quote[] }).quotes[0]!;
  });

/** How many stocks to ask about at a time. The public servers turn bigger requests away. */
const BATCH = 8;

async function inBatches<T>(stocks: Stock[], ask: (stock: Stock) => Promise<T>): Promise<T[]> {
  const answers: T[] = [];
  for (let start = 0; start < stocks.length; start += BATCH) {
    const batch = stocks.slice(start, start + BATCH);
    answers.push(...(await Promise.all(batch.map((stock) => patiently(() => ask(stock))))));
  }
  return answers;
}

export async function fromRobinhoodChain(stocks = STOCKS, block = "latest"): Promise<Count[]> {
  const counts: Count[] = [];
  for (let start = 0; start < stocks.length; start += BATCH) {
    counts.push(...(await ask(stocks.slice(start, start + BATCH), block)));
  }
  return counts;
}

async function ask(stocks: Stock[], block: string, attempt = 1): Promise<Count[]> {
  const calls = stocks.flatMap(({ origin }) => CALLS.map((data) => ({ to: origin, data })));
  const response = await fetch(ROBINHOOD_RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(
      calls.map((call, id) => ({
        jsonrpc: "2.0",
        id,
        method: "eth_call",
        params: [call, block],
      })),
    ),
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 429 && attempt < 6) {
    await new Promise((done) => setTimeout(done, 1_000 * attempt));
    return ask(stocks, block, attempt + 1);
  }
  if (!response.ok) throw new Error(`Robinhood Chain answered ${response.status}.`);
  const answers = (await response.json()) as { id: number; result?: string }[];
  const results = new Map(answers.map(({ id, result }) => [id, result]));
  if (answers.length !== calls.length || results.size !== calls.length)
    throw new Error("Incomplete RPC response.");
  return stocks.map(({ symbol }, index) => {
    const word = (call: number) => {
      const result = results.get(CALLS.length * index + call);
      if (!result || !/^0x[0-9a-f]{64}$/i.test(result)) throw new Error(`${symbol} did not answer.`);
      return BigInt(result);
    };
    const now = word(0);
    return { now, next: word(1) || now, effectiveAt: Number(word(2)) };
  });
}

export const isOne = ({ now }: Count) => shares(now) === 1;
export { shares };
