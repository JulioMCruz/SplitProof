// A whole liquidation on Stellar testnet, in Blend's own pool: `npm run liquidation`. The value of a
// share falls and nobody announced a dividend. A liquidator that the fund approved buys a part of the
// loan, brings the vault's tokens to the vault, and leaves with shares. Then the others go home too.
// With `--save` it also writes the run down for `npm run verify`.
//
// It takes about 17 minutes. Blend's sale starts at nothing and offers a little more every ledger, so
// the liquidator waits until what it gets is worth more than what it pays.

import { DAY, LENT, SALE, SPARE, ending, liquidation, type DayStep, type Offer, type Sale } from "./fund.ts";
import { save } from "./fund-record.ts";
import { EXPLORER } from "./stage.ts";

/** How often to say how the sale goes, in ledgers. One takes about 5 seconds. */
const EVERY = 20;
const money = (dollars: number) => `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const count = (shares: number) => shares.toLocaleString("en-US", { maximumFractionDigits: 7 });

const began = Date.now();
const clock = () => {
  const seconds = Math.round((Date.now() - began) / 1_000);
  return `${String(Math.floor(seconds / 60)).padStart(2)}:${String(seconds % 60).padStart(2, "0")}`;
};
let next = 0;
function offered({ ledger, of, worth, debt }: Offer) {
  if (ledger < next && ledger < of) return;
  next = ledger - (ledger % EVERY) + EVERY;
  const left = Math.max(0, of - ledger);
  const minutes = Math.ceil((left * 5) / 60);
  const wait = left ? `about ${minutes} minute${minutes === 1 ? "" : "s"} left` : "now it is worth it";
  console.log(`${clock()}    ledger ${ledger} of ${of}: ${money(worth)} of collateral for ${money(debt)}, ${wait}`);
}

console.log("A loan is liquidated on Stellar testnet. This takes about 17 minutes, most of it waiting:");
console.log("Blend's sale starts at nothing and offers a little more every 5 seconds.\n");
const steps: DayStep[] = [];
let contracts: Sale | undefined;
for await (const step of liquidation((sale) => (contracts = sale), offered)) {
  steps.push(step);
  console.log(`${clock()}  ${step.say}\n         ${EXPLORER}/tx/${step.receipt.hash}`);
}

const end = await ending(contracts!);
const { borrower, liquidator, lender, vault } = end;
const paid = SALE.dollars - liquidator.dollars;
const got = liquidator.shares - DAY.shares;
const worth = got * DAY.after;
console.log(`
What everybody has, ${clock().trim()} minutes later:
  The liquidator  ${count(liquidator.shares)} shares and ${money(liquidator.dollars)}. It came with ${DAY.shares} and ${money(SALE.dollars)}
                  It paid ${money(paid)} for ${count(got)} shares worth ${money(worth)}: ${money(worth - paid)}, or ${((worth / paid - 1) * 100).toFixed(2)}%
  The borrower    ${count(borrower.shares)} shares and ${money(borrower.dollars)}. It came with ${DAY.shares} and ${money(SPARE)}, and borrowed ${money(DAY.loan)}
                  It paid the other ${money(SPARE + DAY.loan - borrower.dollars)}, and owes nothing
  The lender      ${money(lender.dollars)}. It lent ${money(LENT.day)}
  The vault       ${count(vault.shares)} shares, which it keeps for good`);
if (worth <= paid || borrower.debts || borrower.collaterals || lender.dollars < LENT.day) {
  throw new Error("The run did not end as expected.");
}
if (process.argv.includes("--save")) save({ steps, contracts: contracts!, ending: end });
