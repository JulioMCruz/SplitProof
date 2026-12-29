// The day of a dividend on Stellar testnet, until both borrowers are home: `npm run whole-day`. Two
// borrowers have the same shares and the same loan. The value of a share falls 4.75% because a dividend
// left it. In Blend alone a liquidator buys a part of the loan, and the dividend goes to the pool's
// insurance fund. With SplitProof nobody can, and the borrower gets the dividend. With `--save` it also
// writes the run down for the page and for `npm run verify`.
//
// It takes about 17 minutes. Blend's sale starts at nothing and offers a little more every ledger, so
// the liquidator waits until what it gets is worth more than what it pays.

import { CAME_WITH, DAY, endsWith, wholeDay, type Contracts, type DayStep, type Offer } from "./fund.ts";
import { save } from "./fund-record.ts";
import { saved } from "./home-words.ts";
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

console.log(`Two loans of ${money(DAY.loan)} on Stellar testnet, each on ${money(CAME_WITH)} of shares.`);
console.log("This takes about 17 minutes, most of it waiting for Blend's sale.\n");
const steps: DayStep[] = [];
let contracts: Contracts | undefined;
for await (const step of wholeDay((where) => (contracts = where), offered)) {
  steps.push(step);
  console.log(`${clock()}  ${step.say}\n         ${EXPLORER}/tx/${step.receipt.hash}`);
}

const { plain, vault } = contracts!.borrowers;
const ends = { plain: await endsWith(plain!), vault: await endsWith(vault!) };
console.log(`
Each borrower came with ${money(CAME_WITH)} of shares, and owes nothing now:
  Blend alone      ${money(ends.plain)}
  With SplitProof  ${money(ends.vault)}, which is ${money(saved({ ends }))} more`);
if (ends.plain > 0.97 * CAME_WITH || Math.abs(ends.vault - CAME_WITH) > 5) {
  throw new Error("The run did not end as expected.");
}
if (process.argv.includes("--save")) save({ steps, contracts: contracts!, ends });
