// The same loan over one night, with and without the vault, on Stellar testnet: `npm run dividend`.
// With `--save` it also writes the run down for the page and for `npm run verify`.

import { LOAN, SHARES, dividend, type Contracts, type Landed, type Side } from "./fund.ts";
import { save } from "./fund-record.ts";
import { EXPLORER } from "./stage.ts";

const NAME: Record<Side, string> = { plain: "Blend alone", vault: "With the vault" };
const count = (shares: number) => shares.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 7 });

console.log(`Two borrowers with ${count(SHARES)} shares each borrow $${count(LOAN)}. One night passes.\n`);
const began = Date.now();
const landed: Landed[] = [];
let contracts: Contracts | undefined;
for await (const step of dividend((where) => (contracts = where))) {
  landed.push(step);
  const { row, side, receipt, shares } = step;
  const what = receipt.name ? `${row}, ${receipt.name.toLowerCase()}` : row;
  const now = shares === undefined ? "" : `  ${count(shares)} shares`;
  console.log(`${NAME[side].padEnd(15)} ${what.padEnd(20)} ${EXPLORER}/tx/${receipt.hash}${now}`);
}
const back = (side: Side) => landed.findLast((step) => step.side === side && step.shares)!.shares!;
console.log(`\nBack in the borrower's own account, ${Math.round((Date.now() - began) / 1_000)} seconds later:`);
for (const side of ["plain", "vault"] as const) {
  console.log(`  ${NAME[side].padEnd(15)} ${count(back(side)).padStart(17)} shares  ${EXPLORER}/account/${contracts!.borrowers[side]}`);
}
if (back("plain") !== SHARES || back("vault") <= SHARES + 113) {
  throw new Error("The run did not end as expected.");
}
if (process.argv.includes("--save")) save({ landed, contracts: contracts! });
