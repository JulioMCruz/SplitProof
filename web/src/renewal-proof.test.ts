import { test } from "node:test";
import assert from "node:assert/strict";
import run from "../public/renewal.json" with { type: "json" };
import { replayRenewal } from "./renewal-proof.ts";
test("Two signed terms over a single deposit with two repayments after expiry", () => {
  const r = replayRenewal(run);
  assert.equal(r.count, 16);
  assert(r.seconds > 0);
  assert.notEqual(r.runs[0], r.runs[1]);
  assert(r.repayments.every((n) => n >= 20934270n));
});
test("Renewal cannot reuse the old signatures", () => {
  assert.throws(() => replayRenewal({ ...run, newVotes: run.votes }));
});
test("Missing audit, changed expiry and early refund do not replay", () => {
  for (const [i, j] of [
    [10, 7],
    [6, 3],
    [12, 15],
    [11, 13],
    [14, 3],
  ]) {
    const a = structuredClone(run);
    a.steps[i].preimage = a.steps[j].preimage;
    assert.throws(() => replayRenewal(a));
  }
});
