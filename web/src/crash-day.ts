// A fund that really falls on the day of its dividend, on Stellar testnet: `npm run crash-day`. The
// dividend explains 4.75% of the fall, and the fund loses 20% more. SplitProof gives no price while the
// dividend is missing. When it is here, the numbers still do not add up, so nobody can open the price but
// the guardian, who has to say what a token is worth. Then the loan is sold, and the lender gets paid.
//
// The loan is 70% of the shares. contracts/oracle/tests/dividend.rs runs the same day with other loans and
// with a dividend that never arrives.
// With `--save` it also writes the run down for `npm run verify`. It takes about 20 minutes.

import { readFileSync, writeFileSync } from "node:fs";
import { Asset, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { USDC, buyOnStellar } from "./exchange.ts";
import { DAY, FUND, LENT, SALE, SPARE, dollarsOf, sell, worthIt, type Offer, type Receipt } from "./fund.ts";
import { account, call, list, look, openFund, people, request, setSwitches, shareOf, submit, units, type Place } from "./own-fund.ts";
import { EXPLORER, ONE_SHARE, UNIT, patiently, read, refusal, send, server } from "./stage.ts";

/** The value of a share after the dividend and a real fall of 20%, and a loan of 70% of the shares. */
export const HIT = { fall: 20, after: 18.272, loan: 8_393 };
/** Seconds from the announcement to its date. The value of a share before it has to be written down first. */
const AHEAD = 40;
/** Blend's names for what a request asks. */
const [SUPPLY, WITHDRAW, SUPPLY_COLLATERAL, WITHDRAW_COLLATERAL, BORROW, REPAY, FILL_LIQUIDATION] = [0, 1, 2, 3, 4, 5, 6];
/** Blend gives back no more than there is. */
const EVERYTHING = 100_000_000;
/** How often to say how the sale goes, in ledgers. One takes about 5 seconds. */
const EVERY = 20;

export type CrashDay = {
  date: string;
  contracts: Place & Record<"issuer" | "borrower" | "liquidator" | "lender", string>;
  receipts: Receipt[];
  /** What SplitProof said while the dividend was missing, and once it was here. */
  waited: string[];
  /** What a token of the vault was worth when the guardian opened the price. */
  price: number;
  /** Dollars of the lender when it was over, and shares of the liquidator and of the borrower. */
  ending: Record<"lender" | "liquidator" | "borrower", number>;
};
const FILE = new URL("./crash-day-recorded.json", import.meta.url);
export const crashDay = (): CrashDay => JSON.parse(readFileSync(FILE, "utf8"));

const money = (dollars: number) => `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const sharesIn = async (token: string, who: string) =>
  Number(await patiently(() => read(token, "balance", [account(who)]))) / UNIT;

async function run(): Promise<CrashDay> {
  const began = Date.now();
  const clock = () => new Date(Date.now() - began).toISOString().slice(14, 19);
  const receipts: Receipt[] = [];
  const tell = (name: string, say: string, { hash }: { hash: string }) => {
    receipts.push({ hash, name });
    console.log(`${clock()}  ${say}\n         ${EXPLORER}/tx/${hash}`);
  };

  const [issuer, keeper, owner, lender, ana, liquidator] = await people(6);
  const asset = new Asset("fallFUND", issuer.address);
  await setSwitches(issuer);
  const [place] = await Promise.all([
    openFund({ issuer, keeper, owner }, asset, DAY.before),
    buyOnStellar(ana, [{ asset }, { asset: USDC, amount: `${SPARE}`, most: "100" }]),
    buyOnStellar(liquidator, [{ asset }, { asset: USDC, amount: `${SALE.dollars}`, most: "9500" }]),
    buyOnStellar(lender, [{ asset: USDC, amount: `${LENT.day}`, most: "9500" }]),
  ]);
  const { token, vault, feed, oracle, pool } = place;
  const accounts = { issuer: issuer.address, borrower: ana.address, liquidator: liquidator.address, lender: lender.address };
  console.log(`${clock()}  fallFUND, issued by ${issuer.address}`);

  for (const who of [vault, ana.address, liquidator.address]) {
    await call(issuer, token, "set_authorized", account(who), nativeToScVal(true));
  }
  await list(keeper, place, asset, ONE_SHARE, DAY.before);
  await Promise.all([
    call(issuer, token, "mint", account(ana.address), units(DAY.shares)),
    submit(lender, pool, request(SUPPLY, FUND.usdc, LENT.day)),
  ]);
  const { value: tokens } = await call<bigint>(ana, vault, "deposit", account(ana.address), units(DAY.shares));
  const loan = await submit(ana, pool, request(SUPPLY_COLLATERAL, vault, Number(tokens) / UNIT), request(BORROW, FUND.usdc, HIT.loan));
  tell("Loan", `${money(HIT.loan)} on shares worth ${money(DAY.shares * DAY.before)}, 70%`, loan);

  const { sequence } = await patiently(() => server.getLatestLedger());
  const closed = await patiently(() => server.getLedgers({ startLedger: sequence, pagination: { limit: 1 } }));
  const date = Number(closed.ledgers[0]!.ledgerCloseTime) + AHEAD;
  const ratio = nativeToScVal(Math.floor((UNIT * (DAY.after + DAY.paid)) / DAY.after), { type: "u32" });
  const said = await call(issuer, vault, "announce", ratio, nativeToScVal(UNIT, { type: "u32" }), nativeToScVal(BigInt(date), { type: "u64" }));
  tell("Announcement", `The fund announces ${money(DAY.paid)} per share`, said);
  // Anyone can do this, so nobody signs for it.
  await patiently(() => send(keeper, oracle, "mark", [account(vault)], false));
  await new Promise((done) => setTimeout(done, Math.max(0, (date + 12) * 1_000 - Date.now())));

  const fall = await call(keeper, feed, "set_price", shareOf(asset), units(HIT.after));
  tell("Fall", `A share goes from ${money(DAY.before)} to ${money(HIT.after)}. The dividend explains it down to ${money(DAY.after)}`, fall);

  const waited: string[] = [];
  /** Nobody can sell the loan now. It is a simulation: Stellar refuses before anybody signs. */
  const closedNow = async (when: string) => {
    const { price, status } = await look(place);
    const asked = [nativeToScVal(0, { type: "u32" }), account(ana.address), xdr.ScVal.scvVec([account(FUND.usdc)]), xdr.ScVal.scvVec([account(vault)]), nativeToScVal(SALE.part, { type: "u32" })];
    const [sale, open] = await Promise.all([
      refusal(liquidator, pool, "new_auction", asked),
      refusal(liquidator, oracle, "reopen", [account(vault)]),
    ]);
    if (price !== null || !sale || !open) throw new Error("There is a price, and there should be none.");
    waited.push(status);
    console.log(`${clock()}  ${when}: no price (${status}). Nobody can sell the loan, and nobody but the guardian can open it`);
  };
  await closedNow("The dividend is missing");
  const came = await call(issuer, token, "mint", account(vault), units(Math.floor(((DAY.shares * DAY.paid) / DAY.after) * UNIT) / UNIT));
  tell("Dividend", "The new shares arrive in the vault", came);
  await patiently(() => send(keeper, vault, "sync", [], false));
  await closedNow("The dividend is here");

  const { multiplier } = await patiently(() => read(vault, "share_info", []));
  const worth = (Number(multiplier) / Number(ONE_SHARE)) * HIT.after;
  tell("New price", `The guardian says what a token is worth: ${money(worth)}`, await list(keeper, place, asset, multiplier, worth));
  const { price } = await look(place);

  const sale = await sell(liquidator, pool, ana.address, vault);
  tell("Sale", `Anyone can put ${SALE.part}% of the loan up for sale. Blend starts at nothing`, sale);
  let next = 0;
  const offered = ({ ledger, of, worth, debt }: Offer) => {
    if (ledger < next && ledger < of) return;
    next = ledger - (ledger % EVERY) + EVERY;
    console.log(`${clock()}    ledger ${ledger} of ${of}: ${money(worth)} of shares for ${money(debt)} of the loan`);
  };
  await worthIt({ oracle, pool, collateral: vault }, sale.value, offered, price!);
  const bought = await submit(
    liquidator,
    pool,
    request(FILL_LIQUIDATION, ana.address, 100 / UNIT),
    request(REPAY, FUND.usdc, SALE.dollars),
    request(WITHDRAW_COLLATERAL, vault, EVERYTHING),
  );
  tell("Liquidation", "The liquidator pays that part of the loan, and gets vault tokens", bought);
  const home = async (who: typeof ana) =>
    call(who, vault, "withdraw", account(who.address), units(await sharesIn(vault, who.address)));
  tell("Shares", "It leaves the vault with shares of the fund", await home(liquidator));
  const paid = await submit(ana, pool, request(REPAY, FUND.usdc, HIT.loan / 2), request(WITHDRAW_COLLATERAL, vault, EVERYTHING));
  tell("Pay back", "The borrower pays the rest of the loan", paid);
  tell("Withdraw", "And leaves with the shares that were not sold, the new ones too", await home(ana));
  tell("Lender", "The lender takes everything out of the pool, with interest", await submit(lender, pool, request(WITHDRAW, FUND.usdc, EVERYTHING)));

  const [dollars, taken, left] = await Promise.all([
    dollarsOf(lender.address),
    sharesIn(token, liquidator.address),
    sharesIn(token, ana.address),
  ]);
  console.log(`\nThe lender put in ${money(LENT.day)}, and has ${money(dollars)}.`);
  if (dollars < LENT.day) throw new Error("The run did not end as expected.");
  return {
    date: new Date().toISOString().slice(0, 10),
    contracts: { ...place, ...accounts },
    receipts,
    waited,
    price: price!,
    ending: { lender: dollars, liquidator: taken, borrower: left },
  };
}

if (process.argv[1]?.endsWith("crash-day.ts")) {
  console.log("A fund falls 20% more than its dividend explains, on Stellar testnet.");
  console.log("This takes about 20 minutes, most of it waiting for Blend's sale.\n");
  const recorded = await run();
  if (process.argv.includes("--save")) writeFileSync(FILE, `${JSON.stringify(recorded, null, 2)}\n`);
}
