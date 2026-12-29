// Reads the results of the recorded runs from Stellar testnet again, to compare them with what the page
// says about them. The page and `npm run verify` use it. It signs nothing.

import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { FUND, dollarsOf, endsWith, sharesOf, type Way } from "./fund.ts";
import type { Recorded } from "./fund-record.ts";
import { RESULTS, count, type Found, type Result, type Story } from "./home-words.ts";
import { UNIT, look, patiently, read, server, type Loan, type View } from "./stage.ts";

/** Who ran the recorded split of `recorded.json`. The stage keeps its two pools under this account. */
const SPLIT_RUN = "GAZJZLWCNHVG27TPCBQOZWJOR6DJCK4T7O4CVK6SAZFENFOCK7EQVTS5";
/** Who ran the recorded crash of IBM, in the same way. */
const PAUSE_RUN = "GCKCR6GCDTJJME54M4LP6ODGWZFCZQKEVCQWJFABZI4FIOVGFNL37EYY";
/** In whole dollars, what was missing in one pool right after the split, and what was stuck in another after the crash. */
const [SHORT, STUCK] = [16_807, 1_900];
/** Blend's number for the sale of a part of a loan. */
const LOAN_SALE = 0;

type Runs = Pick<Recorded, "contracts" | "returned" | "days" | "whole">;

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

/** Dollars that the stock of a loan does not cover, in one of the two pools of the recorded split. */
async function missing(side: "careful" | "guarded", split: Promise<View>): Promise<number> {
  const { [side]: loan, sharesPerToken, sharePrice } = await split;
  return Math.max(0, loan.debt - loan.collateral * sharesPerToken * sharePrice);
}
/** That loan is still open, so what is missing grows with the interest. */
const shortBy = async (split: Promise<View>): Promise<Found> => {
  const dollars = await missing("careful", split);
  return { right: dollars >= SHORT, found: `$${count(dollars)}` };
};
export const splitNow = () => patiently(() => look({ address: SPLIT_RUN }));
export const pauseNow = () => patiently(() => look({ address: PAUSE_RUN }));
/**
 * Dollars of a loan that nobody can liquidate, because its pool has no price. That loan is open too. A
 * sale that has begun goes on without one, and a day after the recorded run its price is too old.
 */
export const heldUp = ({ price, debt, inLiquidation }: Loan) => (price === null && !inLiquidation ? debt : 0);
async function stuck(side: "careful" | "guarded", crash: Promise<View>): Promise<Found> {
  const dollars = heldUp((await crash)[side]);
  return { right: side === "careful" ? dollars >= STUCK : dollars === 0, found: `$${count(dollars)}` };
}

/** What the accounts behind the numbers of a recorded story have right now. */
export function finalBalances(story: Story, { contracts, returned, whole }: Runs): Partial<Record<Way, Promise<Found>>> {
  const compare = async (answer: Promise<number>, said: number, sign = "$") => {
    const found = `${sign}${count(await answer)}`;
    return { right: found === `${sign}${count(said)}`, found };
  };
  if (story === "night") {
    const { plain, vault } = contracts.borrowers;
    return { plain: compare(sharesOf(plain!), returned.plain, ""), vault: compare(sharesOf(vault!), returned.vault, "") };
  }
  if (story === "split") {
    const split = splitNow();
    return { plain: shortBy(split), vault: same("split-vault", missing("guarded", split).then((dollars) => `$${count(dollars)}`)) };
  }
  if (story === "pause") {
    const crash = pauseNow();
    return { plain: stuck("careful", crash), vault: stuck("guarded", crash) };
  }
  const { ways, contracts: where } = whole[story]!;
  const end = (way: Way) =>
    story === "crash"
      ? compare(dollarsOf(where.lenders![way]!), ways[way].back!)
      : compare(endsWith(where.borrowers[way]!), ways[way].ends!);
  return { plain: end("plain"), solo: end("solo"), vault: end("vault") };
}

/** One answer from Stellar for each result on the page. They come at their own pace. */
export function results(runs: Runs): Record<Result, Promise<Found>> {
  const { contracts, days, whole } = runs;
  const day = days.dividend!;
  const large = whole.dividend!.contracts;
  const crash = whole.crash!.contracts;
  const [split, pause] = [splitNow(), pauseNow()];
  const code = async (pools: string[]) => {
    const same = await Promise.all(pools.map(runsBlend));
    return `${same.filter(Boolean).length} of ${pools.length}`;
  };
  const [ends, nights, lenders] = (["dividend", "night", "crash"] as const).map((story) => finalBalances(story, runs));
  return {
    "split-plain": shortBy(split),
    "split-vault": same("split-vault", missing("guarded", split).then((dollars) => `$${count(dollars)}`)),
    "pause-plain": stuck("careful", pause),
    "pause-vault": stuck("guarded", pause),
    "ends-plain": ends!.plain!,
    "ends-solo": ends!.solo!,
    "ends-vault": ends!.vault!,
    "night-plain": nights!.plain!,
    "night-vault": nights!.vault!,
    "fund-plain": same("fund-plain", putAside(contracts.plain!, FUND.token)),
    "fund-vault": same("fund-vault", putAside(contracts.guarded, contracts.vault)),
    "sale-plain": same("sale-plain", forSale(day.plain!, day.borrowers.plain!, FUND.token)),
    "sale-vault": same("sale-vault", forSale(day.guarded, day.borrowers.vault!, day.vault)),
    "crash-plain": lenders!.plain!,
    "crash-vault": lenders!.vault!,
    "code-plain": same(
      "code-plain",
      Promise.all([split, pause]).then(([one, two]) => code([contracts.plain!, day.plain!, large.plain!, crash.plain!, one.scene.careful, two.scene.careful])),
    ),
    "code-vault": same(
      "code-vault",
      Promise.all([split, pause]).then(([one, two]) => code([contracts.guarded, day.guarded, large.guarded, crash.guarded, one.scene.guarded, two.scene.guarded])),
    ),
  };
}
