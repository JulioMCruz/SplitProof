// Opens a Blend pool from ordinary test accounts, with the code that the stage uses for its own pools. The
// stage only opens a pool that takes a fund's shares as they are on the quiet night.

import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { create, patiently, send, type Visitor } from "./stage.ts";

const account = (address: string) => new Address(address).toScVal();
const u32 = (value: number) => nativeToScVal(value, { type: "u32" });

/** The same settings as `reserve` in contracts/fund-stage/src/lib.rs. */
function reserve(index: number, c_factor: number, l_factor: number) {
  const numbers = {
    c_factor,
    decimals: 7,
    index,
    l_factor,
    max_util: 9_500_000,
    r_base: 1_000,
    r_one: 500_000,
    r_three: 5_000_000,
    r_two: 1_000_000,
    reactivity: 0,
    util: 5_000_000,
  };
  const types = Object.fromEntries(Object.keys(numbers).map((key) => [key, ["symbol", "u32"]]));
  return nativeToScVal(
    { ...numbers, enabled: true, supply_cap: 2n ** 63n - 1n },
    { type: { ...types, enabled: ["symbol", null], supply_cap: ["symbol", "i128"] } },
  );
}

/** A new pool that reads the prices of `oracle`. It takes and lends nothing yet. The answer is its address. */
export async function createPool(owner: Visitor, name: string, oracle: string): Promise<string> {
  const backstop = account(deployment.backstop);
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const args = [account(owner.address), nativeToScVal(name), account(oracle), u32(1_000_000), u32(4)];
  args.push(nativeToScVal(0n, { type: "i128" }), backstop, backstop);
  return (await patiently(() => create(owner, deployment.wasm.blend_pool_v2, args, salt))).value;
}

/**
 * From here on, the pool lends `usdc` at 90% of the value of `collateral`. An account's transactions wait
 * for each other, so `helper` takes the ones that anybody can send.
 */
export async function openPool(owner: Visitor, helper: Visitor, pool: string, collateral: string, usdc: string) {
  const queue = (asset: string, config: xdr.ScVal) =>
    patiently(() => send(owner, pool, "queue_set_reserve", [account(asset), config]));
  const list = (asset: string) => patiently(() => send(helper, pool, "set_reserve", [account(asset)], false));
  await queue(collateral, reserve(0, 9_000_000, 0));
  await Promise.all([list(collateral), queue(usdc, reserve(1, 0, 9_500_000))]);
  await Promise.all([list(usdc), patiently(() => send(owner, pool, "set_status", [u32(0)]))]);
}
