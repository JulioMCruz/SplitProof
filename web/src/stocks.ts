// The 47 stock tokens that live on Robinhood Chain and also trade on Stellar, and how many shares one
// token of each stands for: as written on Robinhood Chain, and as copied to the registry on testnet.

import { Address, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { read, shares } from "./stage.ts";
import list from "./stocks.json" with { type: "json" };

export const REGISTRY = deployment.registry;
const ROBINHOOD_RPC = "https://rpc.mainnet.chain.robinhood.com";
/** What every ERC-8056 token answers: `uiMultiplier()`, `newUIMultiplier()` and `effectiveAt()`. */
const CALLS = ["0xa60bf13d", "0xdc767007", "0x97a4064f"];

export type Stock = {
  symbol: string;
  /** Its contract on Stellar's main network, and on Robinhood Chain. */
  stellar: string;
  origin: string;
};
export const STOCKS: Stock[] = list;

/** Shares per token have 18 decimals, and dates are in seconds. */
export type Count = { now: bigint; next: bigint; effectiveAt: number };

export async function fromRegistry(): Promise<(Count & { checkedAt: number })[]> {
  const tokens = xdr.ScVal.scvVec(STOCKS.map(({ stellar }) => new Address(stellar).toScVal()));
  const infos = await read(REGISTRY, "share_infos", [tokens]);
  return infos.map((info: Record<string, bigint>) => ({
    now: info.multiplier,
    next: info.next_multiplier || info.multiplier,
    effectiveAt: Number(info.next_effective_at || info.effective_at),
    checkedAt: Number(info.checked_at),
  }));
}

/** How many stocks to ask about at a time. The public server turns bigger requests away. */
const BATCH = 8;

export async function fromRobinhoodChain(): Promise<Count[]> {
  const counts: Count[] = [];
  for (let start = 0; start < STOCKS.length; start += BATCH) {
    counts.push(...(await ask(STOCKS.slice(start, start + BATCH))));
  }
  return counts;
}

async function ask(stocks: Stock[], attempt = 1): Promise<Count[]> {
  const calls = stocks.flatMap(({ origin }) => CALLS.map((data) => ({ to: origin, data })));
  const response = await fetch(ROBINHOOD_RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(
      calls.map((call, id) => ({
        jsonrpc: "2.0",
        id,
        method: "eth_call",
        params: [call, "latest"],
      })),
    ),
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 429 && attempt < 6) {
    await new Promise((done) => setTimeout(done, 1_000 * attempt));
    return ask(stocks, attempt + 1);
  }
  if (!response.ok) throw new Error(`Robinhood Chain answered ${response.status}.`);
  const answers = (await response.json()) as { id: number; result?: string }[];
  const results = new Map(answers.map(({ id, result }) => [id, result]));
  return stocks.map(({ symbol }, index) => {
    const word = (call: number) => {
      const result = results.get(CALLS.length * index + call);
      if (!result || result === "0x") throw new Error(`${symbol} did not answer.`);
      return BigInt(result);
    };
    const now = word(0);
    return { now, next: word(1) || now, effectiveAt: Number(word(2)) };
  });
}

export const isOne = ({ now }: Count) => shares(now) === 1;
export { shares };
