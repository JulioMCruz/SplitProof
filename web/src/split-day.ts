// The day SanDisk split, as Robinhood Chain recorded it: `npm run split-day`. It needs no key. The
// price that lenders there read was stopped by hand and started again by hand.
// `contracts/oracle/tests/real_day.rs` takes SplitProof through the same day.

import { ROBINHOOD_RPC, STAND_IN } from "./stocks.ts";

const EXPLORER = "https://robinhoodchain.blockscout.com/tx";
/** Chainlink's price of one SanDisk token on Robinhood Chain. Morpho's SanDisk markets read it. */
const FEED = "0xfb133fa4b7b385802b693a293606682df47109a3";
/** The last price before the stop, and the first one after it. `getRoundData(uint80)`. */
const ROUNDS = [10330n, 10331n].map((round) => ({
  to: FEED,
  data: `0x9a6fc8f5${((1n << 64n) + round).toString(16).padStart(64, "0")}`,
}));
/** What the token's contract said, and the first bytes of the event that says it. */
const EVENTS = [
  {
    say: "The issuer stops the price",
    topic: "0xe28b7053", // OraclePaused()
    hash: "0xe9d3cc34db8675163ca980b9d54455fead391e6c51ccb6b05d827b12d0127528",
  },
  {
    say: "It schedules 8 shares a token",
    topic: "0x2205df45", // UIMultiplierUpdated(uint256,uint256,uint256)
    hash: "0x7c1b0cee7947ebd40e1f6d3d08b166c5420b022b0091dd34b4ca288c9d8d0f8f",
  },
  {
    say: "The issuer starts the price again",
    topic: "0xa274116f", // OracleUnpaused()
    hash: "0x6133adb5ea1f0abfe6a55089e5d95fa353a0f2cf87a5db2d0cec05188c033d2e",
  },
];

type Receipt = { blockNumber: string; logs: { address: string; topics: string[]; data: string }[] };

async function ask<T>(method: string, params: unknown[]): Promise<T> {
  const response = await fetch(ROBINHOOD_RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Robinhood Chain answered ${response.status}.`);
  const { result } = (await response.json()) as { result?: T };
  if (!result) throw new Error(`Robinhood Chain had no answer for ${method}.`);
  return result;
}

const word = (data: string, index: number) =>
  Number(BigInt(`0x${data.slice(2 + 64 * index, 66 + 64 * index)}`));
const clock = (seconds: number) => new Date(seconds * 1_000).toISOString().slice(11, 19);
const lasted = (seconds: number) =>
  `${Math.floor(seconds / 3_600)} h ${Math.floor((seconds % 3_600) / 60)} min`;

type Moment = { time: number; say: string; hash?: string };

async function happened({ say, topic, hash }: (typeof EVENTS)[number]) {
  const { blockNumber, logs } = await ask<Receipt>("eth_getTransactionReceipt", [hash]);
  const log = logs.find(({ topics }) => topics[0]!.startsWith(topic));
  if (log?.address.toLowerCase() !== STAND_IN.origin.toLowerCase()) {
    throw new Error(`That transaction does not say it: ${say}.`);
  }
  const block = await ask<{ timestamp: string }>("eth_getBlockByNumber", [blockNumber, false]);
  return { time: Number(block.timestamp), say, hash, data: log.data };
}

const [stopped, scheduled, started] = await Promise.all(EVENTS.map(happened));
const [last, next] = await Promise.all(
  ROUNDS.map(async (call) => {
    const answer = await ask<string>("eth_call", [call, "latest"]);
    return { dollars: (word(answer, 1) / 1e8).toFixed(2), time: word(answer, 3) };
  }),
);
const split = word(scheduled!.data, 2);
const moments: Moment[] = [
  stopped!,
  scheduled!,
  started!,
  { time: last!.time, say: `The feed says $${last!.dollars}, and nothing new until it starts again` },
  { time: split, say: "A token stands for 8 shares" },
  { time: next!.time, say: `The feed says $${next!.dollars}` },
];

console.log(`${new Date(split * 1_000).toISOString().slice(0, 10)}, UTC`);
for (const { time, say, hash } of moments.sort((a, b) => a.time - b.time)) {
  console.log(`${clock(time)}  ${say}`);
  if (hash) console.log(`          ${EXPLORER}/${hash}`);
}
console.log(`
Stopped by hand for ${lasted(started!.time - stopped!.time)}, until ${lasted(started!.time - split)} after the split.
The feed kept the same price for ${lasted(next!.time - last!.time)}.`);
