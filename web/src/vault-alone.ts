// The day of the dividend with the vault alone, on Stellar testnet: `npm run vault-alone`. The shares, the
// loan and the fall are the ones of `npm run whole-day`, and the vault is the same. Only the price is the
// usual one: the value of a share, times the shares in a token. It does not wait for the dividend, so the
// healthy loan goes up for sale here too, and the dividend of the shares that were sold goes with them.
//
// The fund paid four days after the fall, and Blend's sale takes about a quarter of an hour. So here the
// sale ends first. The same day is a test in contracts/oracle/tests/dividend.rs.
// With `--save` it also writes the run down for the page and for `npm run verify`. It takes about 20 minutes.

import { readFileSync, writeFileSync } from "node:fs";
import { Asset, nativeToScVal } from "@stellar/stellar-sdk";
import { USDC, buyOnStellar } from "./exchange.ts";
import { CAME_WITH, DAY, FUND, LENT, SALE, SPARE, endsWith, sell, sharesOf, worthIt, type Offer, type Receipt } from "./fund.ts";
import { account, call, openFund, people, request, setSwitches, shareOf, submit, units, type Place } from "./own-fund.ts";
import { EXPLORER, UNIT, caughtUp, patiently, send, server, type Visitor } from "./stage.ts";

/** Seconds from the announcement to its date. */
const AHEAD = 40;
/** Blend's names for what a request asks. */
const [SUPPLY, SUPPLY_COLLATERAL, WITHDRAW_COLLATERAL, BORROW, REPAY, FILL_LIQUIDATION] = [0, 2, 3, 4, 5, 6];
/** Blend gives back no more than there is. */
const EVERYTHING = 100_000_000;
/** How often to say how the sale goes, in ledgers. One takes about 5 seconds. */
const EVERY = 20;

export type VaultAlone = {
  date: string;
  contracts: Place & Record<"issuer" | "borrower" | "liquidator", string>;
  receipts: Receipt[];
  /** Vault tokens that went up for sale, new shares that the dividend brought, and the borrower's part of them. */
  sale: number;
  paid: number;
  kept: number;
  /** What the borrower has at the end, in dollars. */
  ends: number;
};
const FILE = new URL("./vault-alone-recorded.json", import.meta.url);
export const vaultAlone = (): VaultAlone => JSON.parse(readFileSync(FILE, "utf8"));

const money = (dollars: number) => `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function run(): Promise<VaultAlone> {
  const began = Date.now();
  const clock = () => new Date(Date.now() - began).toISOString().slice(14, 19);
  const receipts: Receipt[] = [];
  const tell = (name: string, say: string, { hash }: { hash: string }) => {
    receipts.push({ hash, name });
    console.log(`${clock()}  ${say}\n         ${EXPLORER}/tx/${hash}`);
  };

  const [issuer, keeper, owner, lender, ana, liquidator] = await people(6);
  const asset = new Asset("soloFUND", issuer.address);
  await setSwitches(issuer);
  const [place] = await Promise.all([
    openFund({ issuer, keeper, owner }, asset, DAY.before, false),
    buyOnStellar(ana, [{ asset }, { asset: USDC, amount: `${SPARE}`, most: "100" }]),
    buyOnStellar(liquidator, [{ asset }, { asset: USDC, amount: `${SALE.dollars}`, most: "9500" }]),
    buyOnStellar(lender, [{ asset: USDC, amount: `${LENT.day}`, most: "9500" }]),
  ]);
  const { token, vault, feed, oracle, pool } = place;
  console.log(`${clock()}  soloFUND, issued by ${issuer.address}`);

  for (const who of [vault, ana.address, liquidator.address]) {
    await call(issuer, token, "set_authorized", account(who), nativeToScVal(true));
  }
  await Promise.all([
    call(issuer, token, "mint", account(ana.address), units(DAY.shares)),
    submit(lender, pool, request(SUPPLY, FUND.usdc, LENT.day)),
  ]);
  const { value: tokens } = await call<bigint>(ana, vault, "deposit", account(ana.address), units(DAY.shares));
  const loan = await submit(ana, pool, request(SUPPLY_COLLATERAL, vault, Number(tokens) / UNIT), request(BORROW, FUND.usdc, DAY.loan));
  tell("Loan", `${money(DAY.loan)} on shares worth ${money(CAME_WITH)}`, loan);

  const { sequence } = await patiently(() => server.getLatestLedger());
  const closed = await patiently(() => server.getLedgers({ startLedger: sequence, pagination: { limit: 1 } }));
  const date = Number(closed.ledgers[0]!.ledgerCloseTime) + AHEAD;
  const ratio = nativeToScVal(Math.floor((UNIT * (DAY.after + DAY.paid)) / DAY.after), { type: "u32" });
  const said = await call(issuer, vault, "announce", ratio, nativeToScVal(UNIT, { type: "u32" }), nativeToScVal(BigInt(date), { type: "u64" }));
  tell("Announcement", `The fund announces ${money(DAY.paid)} per share`, said);
  await new Promise((done) => setTimeout(done, Math.max(0, (date + 12) * 1_000 - Date.now())));
  const fall = await call(keeper, feed, "set_price", shareOf(asset), units(DAY.after));
  tell("Fall", `A share goes from ${money(DAY.before)} to ${money(DAY.after)}, and the usual price passes it on`, fall);

  const sale = await sell(liquidator, pool, ana.address, vault);
  const lot = Number(sale.value.lot[vault]) / UNIT;
  tell("Auction started", `Somebody liquidates the healthy loan: ${lot.toFixed(2)} of ${DAY.shares} vault tokens are for sale`, sale);
  let next = 0;
  const offered = ({ ledger, of, worth, debt }: Offer) => {
    if (ledger < next && ledger < of) return;
    next = ledger - (ledger % EVERY) + EVERY;
    console.log(`${clock()}    ledger ${ledger} of ${of}: ${money(worth)} of shares for ${money(debt)} of the loan`);
  };
  await worthIt({ oracle, pool, collateral: vault }, sale.value, offered);
  const bought = await submit(
    liquidator,
    pool,
    request(FILL_LIQUIDATION, ana.address, 100 / UNIT),
    request(REPAY, FUND.usdc, SALE.dollars),
    request(WITHDRAW_COLLATERAL, vault, EVERYTHING),
  );
  tell("Sold", "The liquidator pays that part of the loan, and gets vault tokens", bought);

  const paid = Math.floor(((DAY.shares * DAY.paid) / DAY.after) * UNIT) / UNIT;
  tell("Dividend", `${paid.toFixed(2)} new shares arrive in the vault`, await call(issuer, token, "mint", account(vault), units(paid)));
  await patiently(() => send(keeper, vault, "sync", [], false));
  const home = async (who: Visitor) =>
    call<bigint>(who, vault, "withdraw", account(who.address), units(await caughtUp(() => sharesOf(who.address, vault), 1 / UNIT)));
  tell("Liquidator leaves", "It leaves with the shares it bought, and their part of the dividend", await home(liquidator));
  const back = await submit(ana, pool, request(REPAY, FUND.usdc, DAY.loan / 2), request(WITHDRAW_COLLATERAL, vault, EVERYTHING));
  tell("Pay back", "The borrower pays the rest of the loan", back);
  const left = await home(ana);
  tell("Withdraw", "And leaves with the shares that were not sold, and their part of the dividend", left);

  const shares = Number(left.value) / UNIT;
  const ends = await caughtUp(() => endsWith(ana.address, token), shares * DAY.after);
  console.log(`\nThe borrower came with ${money(CAME_WITH)} of shares, and has ${money(ends)}.`);
  if (ends > 0.99 * CAME_WITH) throw new Error("The run did not end as expected.");
  return {
    date: new Date().toISOString().slice(0, 10),
    contracts: { ...place, issuer: issuer.address, borrower: ana.address, liquidator: liquidator.address },
    receipts,
    sale: lot,
    paid,
    // The new shares are spread evenly over everything in the vault.
    kept: (shares * paid) / (DAY.shares + paid),
    ends,
  };
}

if (process.argv[1]?.endsWith("vault-alone.ts")) {
  console.log("The day of a dividend with the vault alone, on Stellar testnet.");
  console.log("This takes about 20 minutes, most of it waiting for Blend's sale.\n");
  const recorded = await run();
  if (process.argv.includes("--save")) writeFileSync(FILE, `${JSON.stringify(recorded, null, 2)}\n`);
}
