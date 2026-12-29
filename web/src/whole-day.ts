// A day when a share falls 4.75%, on Stellar testnet, until everybody is home: `npm run whole-day`. The same
// loan three ways: in Blend alone, with the vault and the usual price, and with SplitProof. It runs the day of
// a dividend and a real crash at the same time. `npm run whole-day -- crash` runs one of them.
// With `--save` it also writes the runs down for the page and for `npm run verify`.
//
// It takes about 20 minutes. Blend's sale starts at nothing and offers a little more every ledger, so the
// liquidator waits until what it gets is worth more than what it pays. The dividend comes when the sales are
// over: the real one was paid four days after the fall.

import { CAME_WITH, LENT, WAYS, fundDay, type Contracts, type DayStep, type Offer, type Way } from "./fund.ts";
import { save } from "./fund-record.ts";
import { freshDay, goOn, saved, type Fall } from "./home-words.ts";
import { EXPLORER } from "./stage.ts";

const money = (dollars: number) => `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** How often to say how a sale goes, in ledgers. One takes about 5 seconds. */
const EVERY = 40;
const NAME: Record<Way, string> = { plain: "Blend alone", solo: "The vault alone", vault: "With SplitProof" };

const began = Date.now();
const clock = () => new Date(Date.now() - began).toISOString().slice(14, 19);

async function run(story: "dividend" | "crash"): Promise<Fall & { contracts: Contracts }> {
  const next: Partial<Record<Way, number>> = {};
  const offered = (way: Way, { ledger, of, worth, debt }: Offer) => {
    if (ledger < (next[way] ?? 0) && ledger < of) return;
    next[way] = ledger - (ledger % EVERY) + EVERY;
    console.log(`${clock()}  ${story}    ${NAME[way]}, ledger ${ledger} of ${of}: ${money(worth)} of shares for ${money(debt)} of the loan`);
  };
  let contracts: Contracts | undefined;
  let day = freshDay(new Date().toISOString().slice(0, 10));
  const plan = { beside: ["plain", "solo"], opened: (all: Contracts) => (contracts = all), offered, inOrder: true } as const;
  for await (const step of fundDay(story, plan)) {
    day = goOn(day, step as DayStep);
    console.log(`${clock()}  ${story}  ${NAME[step.receipt.side ?? "vault"]}: ${step.say}\n         ${EXPLORER}/tx/${step.receipt.hash}`);
  }
  return { ...day, contracts: contracts! };
}

const asked = process.argv.slice(2).filter((one) => one === "dividend" || one === "crash");
const stories = asked.length ? asked : (["dividend", "crash"] as const);
console.log(`Three loans of the same size on Stellar testnet: ${stories.join(" and ")}. This takes about 20 minutes.\n`);
const all = await Promise.all(stories.map(async (story) => ({ story, day: await run(story) })));

for (const { story, day } of all) {
  const { ways } = day;
  if (story === "dividend") {
    console.log(`\nA dividend. Each borrower came with ${money(CAME_WITH)} of shares, and owes nothing now:`);
    for (const way of WAYS) console.log(`  ${NAME[way].padEnd(18)}${money(ways[way].ends!)}`);
    console.log(`SplitProof leaves ${money(saved(day))} more than Blend alone.`);
    if (!(ways.plain.ends! < ways.solo.ends! && ways.solo.ends! < 0.99 * CAME_WITH && Math.abs(ways.vault.ends! - CAME_WITH) < 5)) {
      throw new Error("The day of the dividend did not end as expected.");
    }
  } else {
    console.log(`\nA real crash. Each lender put in ${money(LENT.day)}, and has now:`);
    for (const way of WAYS) console.log(`  ${NAME[way].padEnd(18)}${money(ways[way].back!)}`);
    if (WAYS.some((way) => ways[way].back! < LENT.day)) throw new Error("The crash did not end as expected.");
  }
  if (process.argv.includes("--save")) save({ story, day });
}
