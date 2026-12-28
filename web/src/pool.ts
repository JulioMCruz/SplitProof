// Reads the pool that stays open on testnet: what SplitProof tells it, and the loan it has given.

import { Address, xdr } from "@stellar/stellar-sdk";
import { STATUS, type Status, UNIT, patiently, read, shares } from "./stage.ts";
import { LIVE, REGISTRY } from "./stocks.ts";

/** Out of one: the pool lends 70% of the stock's value, and dollars count for 95% of theirs. */
const LIMIT = 0.7 * 0.95;
/** Blend keeps its interest rates with 12 decimals. */
const RATE = 10n ** 12n;

export type LivePool = {
  /** Shares per token, and what SplitProof says a whole token is worth in dollars, if anything. */
  count: number;
  token: number | null;
  status: Status;
  /** One test dollar in dollars, as Reflector quotes it. */
  dollar: number | null;
  /** When the price of the stock was published, in seconds. */
  time: number;
  collateral: number;
  debt: number;
};

const address = (id: string) => new Address(id).toScVal();
const asset = (id: string) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"), address(id)]);
const dollars = (answer: { price: bigint } | null) => (answer ? Number(answer.price) / UNIT : null);

export const livePool = (): Promise<LivePool> =>
  patiently(async () => {
    const [stock, usdc] = [address(LIVE.stock), address(LIVE.usdc)];
    const [info, token, dollar, status, positions, stockReserve, usdcReserve] = await Promise.all([
      read(REGISTRY, "share_info_of", [stock]),
      read(LIVE.oracle, "lastprice", [asset(LIVE.stock)]),
      read(LIVE.oracle, "lastprice", [asset(LIVE.usdc)]),
      read(LIVE.oracle, "status", [stock]),
      read(LIVE.pool, "get_positions", [address(LIVE.borrower)]),
      read(LIVE.pool, "get_reserve", [stock]),
      read(LIVE.pool, "get_reserve", [usdc]),
    ]);
    const amount = (held: bigint | undefined, rate: bigint) =>
      Number(((held ?? 0n) * rate) / RATE) / UNIT;
    return {
      count: shares(info.multiplier),
      token: dollars(token),
      status: STATUS[status] ?? "no-price",
      dollar: dollars(dollar),
      time: Number(token?.timestamp ?? 0),
      collateral: amount(positions.collateral[stockReserve.config.index], stockReserve.data.b_rate),
      debt: amount(positions.liabilities[usdcReserve.config.index], usdcReserve.data.d_rate),
    };
  });

/** How many dollars the pool lends on stock worth this much. */
export const lends = (value: number) => value * LIMIT;

/** The two commands that put SplitProof between today's prices and a stock, as they are on testnet. */
export const commands = (oracleWasm: string, count: number, token: number) =>
  `stellar contract deploy --wasm-hash ${oracleWasm} \\
  --source guardian --network testnet --alias splitproof \\
  -- --guardian guardian --feed ${LIVE.router}

stellar contract invoke --id splitproof --source guardian --network testnet -- list \\
  --token ${LIVE.stock} \\
  --feed_asset '{"Other":"SNDK"}' \\
  --source '{"Registry":"${REGISTRY}"}' \\
  --rules '{"close_before":21600,"max_move_bps":2000,
            "max_price_age":86400,"max_mark_age":86400,
            "max_count_age":21600,"watch_for":259200}' \\
  --expected '{"multiplier":"${BigInt(Math.round(count * 1e6)) * 10n ** 12n}",
               "price":"${Math.round(token * UNIT)}"}'`;
