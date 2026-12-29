// A share falls 4.75% on three loans at the same time, on Stellar testnet: `npm run fund-day`. In one
// it is a dividend, in one a crash, and in one the payment does not explain the fall. The one with the
// dividend also has the same loan in Blend alone beside it. With `--save` it writes the run down for the
// page and for `npm run verify`.

import { CASES, fundDay, type Case, type Contracts, type DayStep, type Side } from "./fund.ts";
import { save } from "./fund-record.ts";
import { ANSWERS } from "./home-words.ts";
import { EXPLORER } from "./stage.ts";

const HEADING: Record<Case, string> = {
  dividend: "A dividend",
  crash: "A crash, with no dividend",
  mismatch: "A dividend that does not explain the fall",
};

const cases: Partial<Record<Case, DayStep[]>> = {};
const days: Partial<Record<Case, Contracts>> = {};
async function tell(story: Case): Promise<string> {
  const steps: DayStep[] = [];
  const beside = story === "dividend" ? (["plain"] as const) : [];
  for await (const step of fundDay(story, { beside, opened: (where) => (days[story] = where) })) steps.push(step);
  cases[story] = steps;
  const answers = (side: Side) =>
    steps.flatMap(({ answer, receipt }) => ((receipt.side ?? "vault") === side && answer) || []).join();
  const lines = steps.map(({ say, receipt }) => `  ${say}\n    ${EXPLORER}/tx/${receipt.hash}`);
  const out = [HEADING[story], ...lines].join("\n");
  for (const side of ["plain", "vault"] as const) {
    if (answers(side) !== (ANSWERS[story][side] ?? []).join()) throw new Error(`${out}\n  The pool answered: ${answers(side)}.`);
  }
  return out;
}

console.log("Four loans on Stellar testnet, at the same time. This takes about two minutes.\n");
for (const result of await Promise.allSettled(CASES.map(tell))) {
  if (result.status === "fulfilled") console.log(`${result.value}\n`);
  else {
    console.error(String(result.reason));
    process.exitCode = 1;
  }
}
if (process.argv.includes("--save") && !process.exitCode) save({ cases, days });
