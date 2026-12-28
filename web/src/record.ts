// Runs every story on Stellar testnet and saves what the pools said, for the page to open with.

import { writeFile } from "node:fs/promises";
import { play } from "./play.ts";
import { STORIES } from "./stage.ts";
import { asExpected } from "./words.ts";

const runs = await Promise.all(STORIES.map(play));
if (!runs.every(asExpected)) throw new Error("A pool gave an unexpected answer. Nothing was saved.");
const date = new Date().toISOString().slice(0, 10);
const recorded = { date, runs: Object.fromEntries(runs.map((run) => [run.story, run])) };
await writeFile(
  new URL("./recorded.json", import.meta.url),
  `${JSON.stringify(recorded, null, 2)}\n`,
);
