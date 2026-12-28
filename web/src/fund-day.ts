// A share falls 4.75% on three loans at the same time, on Stellar testnet: `npm run fund-day`. In one
// it is a dividend, in one a crash, and in one the payment does not explain the fall. With `--save` it
// also writes the run down for the page and for `npm run verify`.

import { CASES, fundDay, type Case, type Contracts, type DayStep } from "./fund.ts";
import { save } from "./fund-record.ts";
import { EXPLORER } from "./stage.ts";

const HEADING: Record<Case, string> = {
  dividend: "A dividend",
  crash: "A crash, with no dividend",
  mismatch: "A dividend that does not explain the fall",
};
/** What the pool has to say each time somebody tries to liquidate. */
const EXPECTED: Record<Case, string> = {
  dividend: "no-price,healthy-loan",
  crash: "went-through",
  mismatch: "no-price,no-price",
};

const cases: Partial<Record<Case, DayStep[]>> = {};
const days: Partial<Record<Case, Contracts>> = {};
async function tell(story: Case): Promise<string> {
  const steps: DayStep[] = [];
  for await (const step of fundDay(story, (where) => (days[story] = where))) steps.push(step);
  cases[story] = steps;
  const answers = steps.flatMap((step) => step.answer ?? []).join();
  const lines = steps.map(({ say, receipt }) => `  ${say}\n    ${EXPLORER}/tx/${receipt.hash}`);
  const out = [HEADING[story], ...lines].join("\n");
  if (answers !== EXPECTED[story]) throw new Error(`${out}\n  The pool answered: ${answers}.`);
  return out;
}

console.log("Three loans on Stellar testnet, at the same time. This takes about a minute.\n");
for (const result of await Promise.allSettled(CASES.map(tell))) {
  if (result.status === "fulfilled") console.log(`${result.value}\n`);
  else {
    console.error(String(result.reason));
    process.exitCode = 1;
  }
}
if (process.argv.includes("--save") && !process.exitCode) save({ cases, days });
