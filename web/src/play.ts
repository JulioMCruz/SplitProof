// Plays one story from start to end with a throwaway account.

import { frame, stepsOf, take, type Frame, type Run } from "./run.ts";
import { look, newVisitor, patiently, type Scene, type Story } from "./stage.ts";

/** Each step as soon as Stellar confirms it. Nobody goes after the pools until `press` is over. */
export async function* playing(story: Story, press?: () => Promise<void>): AsyncGenerator<Frame> {
  const visitor = await patiently(newVisitor);
  let scene: Scene | undefined;
  for (const step of stepsOf(story)) {
    if (step === "struck") await press?.();
    const sent = await patiently(() => take(step, visitor, story, scene));
    const view = await patiently(() => look(visitor));
    scene = view.scene;
    yield frame(step, view, sent);
  }
}

export async function play(story: Story): Promise<Run> {
  const run: Run = { story, frames: [] };
  for await (const one of playing(story)) run.frames.push(one);
  return run;
}
