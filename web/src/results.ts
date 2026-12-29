// Reads the results of the recorded runs from Stellar testnet again, to compare them with what the page
// says about them. The page and `npm run verify` use it. It signs nothing.

import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { FUND, dollarsOf, endsWith, sharesOf, type Side } from "./fund.ts";
import type { Recorded } from "./fund-record.ts";
import type { VaultAlone } from "./vault-alone.ts";
import { RESULTS, count, type Found, type Result, type Story } from "./home-words.ts";
import { UNIT, look, patiently, read, server } from "./stage.ts";

/** Who ran the recorded split of `recorded.json`. The stage keeps its two pools under this account. */
const SPLIT_RUN = "GAZJZLWCNHVG27TPCBQOZWJOR6DJCK4T7O4CVK6SAZFENFOCK7EQVTS5";
/** Blend's number for the sale of a part of a loan. */
const LOAN_SALE = 0;

type Runs = Pick<Recorded, "contracts" | "days" | "liquidation" | "alone" | "whole">;

const account = (address: string) => new Address(address).toScVal();
const inUnits = (units: bigint | number) => count(Number(units) / UNIT);

async function runsBlend(contract: string): Promise<boolean> {
  const key = xdr.ScVal.scvLedgerKeyContractInstance();
  const { val } = await patiently(() => server.getContractData(contract, key));
  if (val.type !== "contractData" || val.contractData.val.type !== "scvContractInstance") return false;
  const { executable } = val.contractData.val.instance;
  if (executable.type !== "contractExecutableWasm") return false;
  const hash = Array.from(executable.wasmHash.value, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hash === deployment.wasm.blend_pool_v2;
}

/** The part of a loan's collateral that is for sale, in shares. */
async function forSale(pool: string, borrower: string, collateral: string): Promise<string> {
  // Without a loan there is no sale, and Blend answers that question with an error.
  const { liabilities } = await patiently(() => read(pool, "get_positions", [account(borrower)]));
  if (Object.keys(liabilities).length === 0) return "Nothing for sale";
  const sale = [nativeToScVal(LOAN_SALE, { type: "u32" }), account(borrower)];
  const { lot } = await patiently(() => read(pool, "get_auction", sale));
  return `${inUnits(lot[collateral] ?? 0)} shares for sale`;
}

/** What a pool put aside for its insurance fund, in shares or in vault tokens. */
async function putAside(pool: string, asset: string): Promise<string> {
  const { data } = await patiently(() => read(pool, "get_reserve", [account(asset)]));
  return inUnits(data.backstop_credit);
}

async function same(one: Result, answer: Promise<string>): Promise<Found> {
  const found = await answer;
  return { right: found === RESULTS[one], found };
}

/** What the borrower of the run with the vault alone has at the end. */
export async function soloBalance({ contracts, ends }: Pick<VaultAlone, "contracts" | "ends">): Promise<Found> {
  const found = `$${count(await endsWith(contracts.borrower, contracts.token))}`;
  return { right: found === `$${count(ends)}`, found };
}

/** What each borrower has at the end of the two stories at the top. */
export function finalBalances(story: Story, { contracts, whole }: Pick<Runs, "contracts" | "whole">): Record<Side, Promise<Found>> {
  if (story === "night") {
    const shares = (side: Side) => same(`night-${side}`, sharesOf(contracts.borrowers[side]!).then((held) => count(held)));
    return { plain: shares("plain"), vault: shares("vault") };
  }
  const end = (side: Side) =>
    same(`ends-${side}`, endsWith(whole!.contracts.borrowers[side]!).then((dollars) => `$${count(dollars)}`));
  return { plain: end("plain"), vault: end("vault") };
}

/** One answer from Stellar for each result on the page. They come at their own pace. */
export function results({ contracts, days, liquidation, alone, whole }: Runs): Record<Result, Promise<Found>> {
  const day = days.dividend!;
  const crash = liquidation!.contracts;
  const crashAlone = alone!.contracts;
  const large = whole!.contracts;
  const split = patiently(() => look({ address: SPLIT_RUN }));
  const missing = async (side: "careful" | "guarded") => {
    const view = await split;
    const { debt, collateral } = view[side];
    return Math.max(0, debt - collateral * view.sharesPerToken * view.sharePrice);
  };
  const code = async (pools: string[]) => {
    const same = await Promise.all(pools.map(runsBlend));
    return `${same.filter(Boolean).length} of ${pools.length}`;
  };
  const [ends, nights] = (["large", "night"] as const).map((story) => finalBalances(story, { contracts, whole }));
  return {
    "ends-plain": ends!.plain,
    "ends-vault": ends!.vault,
    "night-plain": nights!.plain,
    "night-vault": nights!.vault,
    "fund-plain": same("fund-plain", putAside(contracts.plain!, FUND.token)),
    "fund-vault": same("fund-vault", putAside(contracts.guarded, contracts.vault)),
    "sale-plain": same("sale-plain", forSale(day.plain!, day.borrowers.plain!, FUND.token)),
    "sale-vault": same("sale-vault", forSale(day.guarded, day.borrowers.vault!, day.vault)),
    "crash-plain": same("crash-plain", dollarsOf(crashAlone.lender).then((dollars) => `$${count(dollars)}`)),
    "crash-vault": same("crash-vault", dollarsOf(crash.lender).then((dollars) => `$${count(dollars)}`)),
    // This loan is still open, so what is missing grows with the interest.
    "split-plain": missing("careful").then((dollars) => ({ right: dollars >= 16_807, found: `$${count(dollars)}` })),
    "split-vault": same("split-vault", missing("guarded").then((dollars) => `$${count(dollars)}`)),
    "code-plain": same(
      "code-plain",
      split.then(({ scene }) => code([contracts.plain!, day.plain!, large.plain!, crashAlone.pool, scene.careful])),
    ),
    "code-vault": same(
      "code-vault",
      split.then(({ scene }) => code([contracts.guarded, day.guarded, large.guarded, crash.guarded, scene.guarded])),
    ),
  };
}
