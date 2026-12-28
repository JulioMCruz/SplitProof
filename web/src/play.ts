// Plays one story from start to end with a throwaway account.

import { frame, stepsOf, take, type Run } from "./run.ts";
import { look, newVisitor, patiently, type Scene, type Story } from "./stage.ts";

export async function play(story: Story): Promise<Run> {
  const visitor = await patiently(newVisitor);
  const run: Run = { story, frames: [] };
  let scene: Scene | undefined;
  for (const step of stepsOf(story)) {
    const sent = await patiently(() => take(step, visitor, story, scene));
    const view = await patiently(() => look(visitor));
    scene = view.scene;
    run.frames.push(frame(step, view, sent));
  }
  return run;
}
