import { test } from "node:test";
import assert from "node:assert/strict";
import rescue from "../public/rescue.json" with { type: "json" };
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
test("Repayment after both auctions opened cancels them and refunds only after B closes", () => {
  const r = replayRenewal(rescue);
  assert.equal(r.mode, "rescue");
  assert.equal(r.count, 18);
  assert.equal(r.seconds, 30);
  assert.equal(r.refund, 48969057n);
  assert.equal(r.fills.length, 0);
  for (const [i, j] of [
    [11, 12],
    [13, 15],
    [14, 17],
    [16, 13],
  ]) {
    const d = structuredClone(rescue);
    d.steps[i].preimage = d.steps[j].preimage;
    assert.throws(() => replayRenewal(d));
  }
  assert.throws(() => replayRenewal({ ...rescue, digest: run.digest }));
});
import liquidation from "../public/liquidation.json" with { type: "json" };
test("Same renewal build fills both auctions after expiry and refunds the exact unused bid", () => {
  const r = replayRenewal(liquidation);
  assert.equal(liquidation.digest, run.digest);
  assert.equal(r.count, 19);
  assert.equal(r.fills.length, 2);
  assert.notEqual(r.fills[0].liquidator, r.fills[1].liquidator);
  assert.equal(r.refund + r.fills[0].received + r.fills[1].received, r.terms.budget);
  assert.ok(r.fills.every((f) => f.cash >= 20934270n && f.received >= f.cash));
  assert.ok(r.seconds > Math.max(...r.fills.map((f) => f.seconds)));
});
test("Reject reordered auction, wrong liquidator, partial release and receipt substitution", () => {
  for (const [i, j] of [
    [11, 12],
    [13, 15],
    [14, 16],
    [16, 18],
    [17, 14],
  ]) {
    const d = structuredClone(liquidation);
    d.steps[i].preimage = d.steps[j].preimage;
    assert.throws(() => replayRenewal(d));
  }
  const d = structuredClone(liquidation);
  d.steps[13].ledger++;
  assert.throws(() => replayRenewal(d));
  assert.throws(() => replayRenewal({ ...liquidation, newVotes: rescue.newVotes }));
});
