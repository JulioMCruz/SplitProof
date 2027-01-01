import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { replayRecovery, type RecoveryRun } from "./workout-check.ts";
const run: RecoveryRun = JSON.parse(
  readFileSync(new URL("../public/workout.json", import.meta.url), "utf8"),
);

test("two matched loans, no C authorization at settlement and both sides fully paid", () => {
  const r = replayRecovery(run);
  assert.equal(r.sources.length, 24);
  assert.equal(r.sources.filter((k) => k === run.people.second).length, 2);
  assert.equal(r.sources[20], run.keeper);
  assert.equal(r.vaultPaid + r.change, 100000000n);
  assert.ok(r.tick >= 160 && r.tick <= 200);
  assert.ok(r.auctionSeconds > r.vaultSeconds);
});
function reject(label: string, edit: (copy: RecoveryRun) => void) {
  test("reject " + label, () => {
    const copy = structuredClone(run);
    edit(copy);
    assert.throws(() => replayRecovery(copy));
  });
}
reject("borrower masquerading as keeper", (r) => {
  r.keeper = r.people.second;
});
reject("pool aliasing", (r) => {
  r.arms.vault.desk.pool = r.arms.auction.desk.pool;
});
reject("modified maturity", (r) => {
  r.arms.vault.due--;
});
reject("substitute custody", (r) => {
  r.steps[16].preimage = r.steps[7].preimage;
});
reject("early release in place of settlement", (r) => {
  r.steps[20].preimage = r.steps[17].preimage;
});
reject("substitute C signature for keeper", (r) => {
  r.steps[20].envelope = r.steps[16].envelope;
});
reject("second payment", (r) => {
  r.steps[21].preimage = r.steps[20].preimage;
});
reject("different auction ledger", (r) => {
  r.steps[22].ledger--;
});
reject("swapped return values", (r) => {
  r.steps[22].preimage = r.steps[20].preimage;
});
reject("tampered receipt order", (r) => {
  r.steps.reverse();
});
