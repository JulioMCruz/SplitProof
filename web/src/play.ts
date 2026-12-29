// Plays one story from start to end with a throwaway account.

import { frame, stepsOf, take, type Frame, type Run } from "./run.ts";
import { look, newVisitor, patiently, type Scene, type Story } from "./stage.ts";

/** Each step as soon as Stellar confirms it. Nobody goes after the pools until `press` is over, and `opened`
 * gets the account that runs it. */
export async function* playing(
  story: Story,
  press?: () => Promise<void>,
  opened?: (address: string) => void,
): AsyncGenerator<Frame> {
  const visitor = await patiently(newVisitor);
  opened?.(visitor.address);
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
