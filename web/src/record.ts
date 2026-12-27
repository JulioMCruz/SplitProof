// Runs both stories on Stellar testnet and saves what the pools said, for the page to open with.

import { writeFile } from "node:fs/promises";
import { MORE, frame, type Run, type Step } from "./run.ts";
import {
  announce,
  borrow,
  look,
  newVisitor,
  open,
  publish,
  reopen,
  strike,
  type SplitKind,
} from "./stage.ts";

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function record(kind: SplitKind): Promise<Run> {
  const visitor = await newVisitor();
  const run: Run = { kind, frames: [], first: null, second: null, third: null };
  const save = async (step: Step, hash?: string) => {
    const view = await look(visitor);
    run.frames.push(frame(step, view, hash));
    console.log(kind, step);
    return view;
  };

  await save("opened", (await open(visitor)).hash);
  let view = await save("announced", (await announce(visitor, kind, 25)).hash);
  while (view.status !== "closing") {
    await pause(1_500);
    view = await look(visitor);
  }
  await save("held");
  while (view.now < (view.effectiveAt ?? 0)) {
    await pause(1_500);
    view = await look(visitor);
  }
  await save("effective");
  await save("published", (await publish(visitor)).hash);
  const first = await strike(visitor);
  run.first = first.value;
  await save("struck", first.hash);
  await save("reopened", (await reopen(visitor, view.scene)).hash);
  const second = await strike(visitor);
  run.second = second.value;
  await save("done", second.hash);
  const third = await borrow(visitor, MORE);
  run.third = third.value;
  await save("lent", third.hash);
  return run;
}

const [split, reverse] = await Promise.all([record("split"), record("reverse")]);
const date = new Date().toISOString().slice(0, 10);
await writeFile(
  new URL("./recorded.json", import.meta.url),
  `${JSON.stringify({ date, split, reverse }, null, 2)}\n`,
);
