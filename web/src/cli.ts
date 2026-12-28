// The whole demo in a terminal, with real transactions on Stellar testnet: `npm run demo`.

import { play } from "./play.ts";
import { EXPLORER, STORIES, type Pool, type Story } from "./stage.ts";
import { NAME, TITLE, asExpected, said, sentence } from "./words.ts";

const HEADING: Record<Story, string> = {
  "price-first": "The price changes first",
  "count-first": "The share count changes first",
  crash: "A real crash, with no split",
};

async function tell(story: Story): Promise<string> {
  const run = await play(story);
  const out = [HEADING[story]];
  for (const now of run.frames) {
    const pool = (name: Pool) => `     ${NAME[name](story).padEnd(20)}${said(name, now, run)}`;
    out.push(`  ${TITLE[now.step](story)}`, `     ${sentence(now, run)}`);
    out.push(pool("careful"), pool("guarded"), `     ${EXPLORER}/tx/${now.hash}`);
  }
  if (!asExpected(run)) throw new Error(`${out.join("\n")}\n  Unexpected answer from a pool.`);
  return out.join("\n");
}

console.log("Running all three stories on Stellar testnet. This takes about a minute.\n");
for (const result of await Promise.allSettled(STORIES.map(tell))) {
  if (result.status === "fulfilled") console.log(`${result.value}\n`);
  else {
    console.error(String(result.reason));
    process.exitCode = 1;
  }
}
