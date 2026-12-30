// Reads the results of the recorded runs from Stellar testnet again, what each pool answered and what it has
// left, to compare them with what the page says about them. The page and `npm run verify` use it. After a run
// of the visitor's own, the page does the same with that one. It signs nothing.

import { Address, nativeToScVal } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { answersNow } from "./decisions.ts";
import { FUND, dollarsOf, endsWith, sharesOf, type Contracts, type Side, type Way } from "./fund.ts";
import type { Recorded } from "./fund-record.ts";
import { RESULTS, count, isStock, type Fall, type FallStory, type Found, type Result, type StockStory, type Story } from "./home-words.ts";
import splits from "./recorded.json" with { type: "json" };
import type { Frame } from "./run.ts";
import { TOKENS, UNIT, codeOf, look, patiently, read, type Loan, type View } from "./stage.ts";

/** Who ran each recorded story of `recorded.json`. The stage keeps the two pools of a run under its account. */
const RAN: Record<StockStory, { by: string; story: keyof typeof splits.runs }> = {
  split: { by: "GAZJZLWCNHVG27TPCBQOZWJOR6DJCK4T7O4CVK6SAZFENFOCK7EQVTS5", story: "count-first" },
  early: { by: "GC2V4IZQ43V5YV6ETT77I4QUNFN66K5U2YRN6HNMH5XBBHCBBBFCDVKJ", story: "price-first" },
  pause: { by: "GCKCR6GCDTJJME54M4LP6ODGWZFCZQKEVCQWJFABZI4FIOVGFNL37EYY", story: "crash" },
};
/** The loans of a stock stay open, so they grow. Blend's rate for them is far below 10% a year. */
const MOST_INTEREST = 0.1;
/** What a loan or a sum can differ by because of the cents, in dollars. */
const CENTS = 0.01;
/** Blend's number for the sale of a part of a loan. */
const LOAN_SALE = 0;

type Runs = Pick<Recorded, "contracts" | "returned" | "days" | "whole">;

const account = (address: string) => new Address(address).toScVal();
const inUnits = (units: bigint | number) => count(Number(units) / UNIT);

const runsBlend = async (contract: string) => (await codeOf(contract)) === deployment.wasm.blend_pool_v2;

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

/** What a run of a stock left behind: who ran it, since when, in milliseconds, and its steps. */
export type Left = { by: string; since: number; frames: readonly Frame[] };
const recordedRun = (story: StockStory): Left => ({
  by: RAN[story].by,
  since: Date.parse(splits.date),
  frames: splits.runs[RAN[story].story].frames as Frame[],
});
/** Both pools of the recorded run of a stock, as they are now. */
export const poolsNow = (story: StockStory) => patiently(() => look({ address: RAN[story].by }));

/** Whether an open loan is still the one that a run left: what it owed then, and no more than the interest since. */
export const sameLoan = (owes: number, owed: number, days: number) =>
  owes > owed - CENTS && owes < owed * (1 + (MOST_INTEREST * days) / 365) + CENTS;

/**
 * Dollars of a loan that nobody can liquidate, because its pool has no price. A sale that has begun goes on
 * without one, and a day after the recorded run its price is too old.
 */
export const heldUp = ({ price, debt, inLiquidation }: Loan) => (price === null && !inLiquidation ? debt : 0);

/** What one pool of a stock's run has right now, and whether it is still what the page says about it. */
export function asLeft(story: StockStory, side: Side, now: View, { since, frames }: Left): Found {
  const pool = side === "plain" ? "careful" : "guarded";
  const { [pool]: loan, sharesPerToken, sharePrice } = now;
  const last = frames.at(-1)!;
  const stock = loan.collateral * sharesPerToken * sharePrice;
  const days = (1_000 * now.now - since) / 86_400_000;
  // The same stock and the same loan. What the run did to them is what the two pools differ in.
  const kept =
    Math.abs(stock - TOKENS * last.sharesPerToken * last.sharePrice) < CENTS && sameLoan(loan.debt, last[pool].debt, days);
  const wrong = side === "plain";
  if (story === "early") {
    return { right: kept && loan.inLiquidation === wrong, found: loan.inLiquidation ? "For sale" : "Not for sale" };
  }
  const dollars = story === "split" ? Math.max(0, loan.debt - stock) : heldUp(loan);
  // After a real fall, nothing is stuck only because the sale of the loan has begun.
  const selling = story === "split" || loan.inLiquidation !== wrong;
  return { right: kept && selling && (wrong ? dollars > 0 : dollars === 0), found: `$${count(dollars)}` };
}

/** A run as the page tells it, and the accounts and contracts that have its numbers. */
export type Told =
  | { story: StockStory; left: Left }
  | { story: "night"; returned: Record<Side, number>; contracts: Contracts }
  | { story: FallStory; ways: Fall["ways"]; contracts: Contracts };

/** What the accounts behind the final numbers of a run have right now. A number that is not there yet is left out. */
export function balancesOf(told: Told, includeSolo = true): Partial<Record<Way, Promise<Found>>> {
  if ("left" in told) {
    const { story, left } = told;
    const pools = patiently(() => look({ address: left.by }));
    const of = (side: Side) => pools.then((now) => asLeft(story, side, now, left));
    return { plain: of("plain"), vault: of("vault") };
  }
  const compare = async (answer: Promise<number>, said: number, sign = "$") => {
    const found = `${sign}${count(await answer)}`;
    return { right: found === `${sign}${count(said)}`, found };
  };
  if (told.story === "night") {
    const { returned, contracts } = told;
    const { plain, vault } = contracts.borrowers;
    return { plain: compare(sharesOf(plain!), returned.plain, ""), vault: compare(sharesOf(vault!), returned.vault, "") };
  }
  const { story, ways, contracts } = told;
  const crash = story === "crash";
  const end = (way: Way) => {
    const said = crash ? ways[way].back : ways[way].ends;
    if (said === undefined) return {};
    return { [way]: compare(crash ? dollarsOf(contracts.lenders![way]!) : endsWith(contracts.borrowers[way]!), said) };
  };
  return { ...end("plain"), ...(includeSolo ? end("solo") : {}), ...end("vault") };
}

/** What the accounts behind the numbers of a recorded story have right now. */
export function finalBalances(story: Story, { contracts, returned, whole }: Runs): Partial<Record<Way, Promise<Found>>> {
  if (isStock(story)) return balancesOf({ story, left: recordedRun(story) });
  if (story === "night") return balancesOf({ story, returned, contracts });
  return balancesOf({ story, ...whole[story]! });
}

/** One answer from Stellar for each result on the page. They come at their own pace. */
export function results(runs: Runs): Record<Result, Promise<Found>> {
  const { contracts, days, whole } = runs;
  const day = days.dividend!;
  const large = whole.dividend!.contracts;
  const crash = whole.crash!.contracts;
  const stocks = { split: poolsNow("split"), early: poolsNow("early"), pause: poolsNow("pause") };
  const demos = Promise.all(Object.values(stocks));
  const of = (story: StockStory, side: Side) => stocks[story].then((now) => asLeft(story, side, now, recordedRun(story)));
  const code = async (pools: string[]) => {
    const same = await Promise.all(pools.map(runsBlend));
    return `${same.filter(Boolean).length} of ${pools.length}`;
  };
  const ends = finalBalances("dividend", runs);
  const nights = finalBalances("night", runs);
  // The 27 checks compare only two lenders. Don't start an unobserved third RPC request.
  const lenders = balancesOf({ story: "crash", ...whole.crash! }, false);
  return {
    ...answersNow(),
    "split-plain": of("split", "plain"),
    "split-vault": of("split", "vault"),
    "early-plain": of("early", "plain"),
    "early-vault": of("early", "vault"),
    "pause-plain": of("pause", "plain"),
    "pause-vault": of("pause", "vault"),
    "ends-plain": ends.plain!,
    "ends-solo": ends.solo!,
    "ends-vault": ends.vault!,
    "night-plain": nights.plain!,
    "night-vault": nights.vault!,
    "fund-plain": same("fund-plain", putAside(contracts.plain!, FUND.token)),
    "fund-vault": same("fund-vault", putAside(contracts.guarded, contracts.vault)),
    "sale-plain": same("sale-plain", forSale(day.plain!, day.borrowers.plain!, FUND.token)),
    "sale-vault": same("sale-vault", forSale(day.guarded, day.borrowers.vault!, day.vault)),
    "crash-plain": lenders.plain!,
    "crash-vault": lenders.vault!,
    "code-plain": same(
      "code-plain",
      demos.then((all) => code([contracts.plain!, day.plain!, large.plain!, crash.plain!, ...all.map(({ scene }) => scene.careful)])),
    ),
    "code-vault": same(
      "code-vault",
      demos.then((all) => code([contracts.guarded, day.guarded, large.guarded, crash.guarded, ...all.map(({ scene }) => scene.guarded)])),
    ),
  };
}
