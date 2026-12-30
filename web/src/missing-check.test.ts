import assert from "node:assert/strict";
import { test } from "node:test";
import { missingReplay } from "./missing-check.ts";
import recorded from "./missing-run.json" with { type: "json" };

test("the count stays at one while the first pair expires, refuses and accepts repayment", () => {
  const v = missingReplay(recorded);
  const age = (i: number) => recorded.steps[i].time - recorded.steps[4].time;
  assert.deepEqual([7,8,9,11].map(age),[15,65,70,80]);
  assert.equal(BigInt(v[7][1].guarded.price) * BigInt(v[7][0]) / 10n**18n, v[5][1].guarded.price);
  assert.equal(v[8][1].oracle_status,9);
  assert.equal(v[11].guarded.debt / 10_000_000n,3900n);
  assert.equal(v[16][1].guarded.in_liquidation,true);
  assert.equal(recorded.digest,"c5235f6dee8ff77afa03bc5d910a6fbd2481021b08bf16ff745f4eaa9975ae05");
});

test("wrong network, substituted result, missing auction and repeated labels are rejected", () => {
  for (const change of [
    (r:typeof recorded) => r.network = "mainnet",
    (r:typeof recorded) => r.steps[9].preimage = r.steps[6].preimage,
    (r:typeof recorded) => r.steps.pop(),
    (r:typeof recorded) => r.steps[11].label = "blocked",
    (r:typeof recorded) => r.steps[4].time--
  ]) {
    const run = structuredClone(recorded);
    change(run);
    assert.throws(() => missingReplay(run),/Unexpected receipt/);
  }
});
