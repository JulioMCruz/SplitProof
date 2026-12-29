// What the shares in one account have paid: `npm run statement -- G…`. It only reads, and it needs no key.
// With `--table` it prints every payment for a spreadsheet: `npm run -s statement -- G… --table > paid.csv`.

import { StrKey } from "@stellar/stellar-sdk";
import { holdings } from "./holdings.ts";
import { missing } from "./shares-words.ts";
import { balancesOf, decimal, inShares, missed, others, statement, table, total } from "./statement.ts";

const address = process.argv.slice(2).find((word) => !word.startsWith("--")) ?? "";
if (!StrKey.isValidEd25519PublicKey(address)) {
  console.error("Write the address of an account on Stellar's main network: npm run statement -- G…");
  process.exit(1);
}
const balances = await balancesOf(address);
const { shares, nights, months, quiet, whole } = await statement(address, balances);
if (process.argv.includes("--table")) {
  process.stdout.write(table(nights));
  process.exit();
}

const dollars = (amount: bigint) =>
  `$${inShares(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
if (nights.length > 0) {
  const other = others(nights).length;
  console.log(`BENJI paid ${dollars(total(nights))} in ${nights.length} payments.`);
  console.log(`  From ${nights.at(-1)!.date} to ${nights[0]!.date}${whole ? "" : ", and more before that"}`);
  console.log(`  Holds ${decimal(shares)} shares now`);
  console.log(`  ${nights.length - other} match the fund's rate, and ${other} were paid on other shares`);
  const days = await missed(quiet);
  console.log(`  ${missing(days, quiet.length)}\n`);
  const line = (cells: string[]) =>
    console.log(`  ${cells.map((cell, index) => (index ? cell.padStart(20) : cell.padEnd(8))).join("")}`);
  line(["Month", "Start", "Bought or received", "Dividends", "Sold or sent", "End"]);
  for (const { month, start, more, amount, less, end } of months) {
    line([month, ...[start, more, amount, less, end].map(decimal)]);
  }
} else {
  console.log("No dividend of BENJI has reached this account.");
}
for (const { stock, tokens, each, next, worth } of await holdings(balances)) {
  const value = worth === null ? "no price now" : `$${(tokens * worth).toFixed(2)}`;
  const change = next ? `, ${next.each} from ${new Date(next.at).toISOString().slice(0, 10)}` : "";
  console.log(`${stock.symbol}: ${tokens} tokens of ${each} shares${change} = ${tokens * each} shares, ${value}`);
}
