// The crash of `npm run liquidation` in Blend alone, on Stellar testnet: `npm run crash-alone`. The value of
// a share falls and nobody announced a dividend. A liquidator buys a part of the loan, the borrower pays the
// rest, and the lender takes its dollars out. With SplitProof the lender gets the same.
// With `--save` it also writes the run down for the page and for `npm run verify`.

import { DAY, LENT, crashAlone, dollarsOf, type Alone, type DayStep, type Offer } from "./fund.ts";
import { save } from "./fund-record.ts";
import { EXPLORER } from "./stage.ts";

const money = (dollars: number) => `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** How often to say how the sale goes, in ledgers. One takes about 5 seconds. */
const EVERY = 20;

const began = Date.now();
const clock = () => new Date(Date.now() - began).toISOString().slice(14, 19);
let next = 0;
function offered({ ledger, of, worth, debt }: Offer) {
  if (ledger < next && ledger < of) return;
  next = ledger - (ledger % EVERY) + EVERY;
  console.log(`${clock()}    ledger ${ledger} of ${of}: ${money(worth)} of shares for ${money(debt)} of the loan`);
}

console.log(`A loan of ${money(DAY.loan)} is liquidated in Blend alone, on Stellar testnet.`);
console.log("This takes about 17 minutes, most of it waiting for Blend's sale.\n");
const steps: DayStep[] = [];
let contracts: Alone | undefined;
for await (const step of crashAlone((where) => (contracts = where), offered)) {
  steps.push(step);
  console.log(`${clock()}  ${step.say}\n         ${EXPLORER}/tx/${step.receipt.hash}`);
}

const lender = await dollarsOf(contracts!.lender);
console.log(`\nThe lender put in ${money(LENT.day)}, and has ${money(lender)}.`);
if (lender < LENT.day) throw new Error("The run did not end as expected.");
if (process.argv.includes("--save")) save({ steps, contracts: contracts!, lender });
