import { test } from "node:test";
import assert from "node:assert/strict";
import run from "../public/commitments.json" with { type: "json" };
import { replayBids } from "./committed-proof.ts";
test("Two borrowers, one escrow per pool, four full Blend liquidations", () => {
  const { control, guarded, signatures, count } = replayBids(run);
  assert.equal(signatures, 2);
  assert.equal(count, 22);
  assert.equal(guarded.backstop, 0n);
  assert(control.backstop > 0n);
  for (const arm of [control, guarded]) {
    const [x, y] = arm.loans;
    assert.notEqual(x.user, y.user);
    assert.equal(arm.refund + x.proceeds + y.proceeds, 48969057n);
    assert.equal(x.paid, y.paid);
    assert.equal(x.paid, arm === guarded ? 20934270n : 35000000n);
    assert(x.seconds > 0 && y.seconds > 0);
  }
});
function reject(mutate: (r: typeof run) => void) {
  const copy = structuredClone(run);
  mutate(copy);
  assert.throws(() => replayBids(copy));
}
test("Duplicated host, repeated public key, swapped signature or wrong terms fail", () => {
  reject((r) => (r.votes[0].host = r.votes[1].host));
  reject((r) => (r.votes[0].key = r.votes[1].key));
  reject((r) => (r.votes[0].sig = r.votes[1].sig));
  reject((r) => (r.votes[1].terms = r.steps[3].preimage));
});
test("Missing release, other network or substituted stage fails", () => {
  reject((r) => r.steps.pop());
  reject((r) => (r.network = "public"));
  reject((r) => (r.steps[4].preimage = r.steps[1].preimage));
});
test("Duplicate fill, wrong ledger or switched refund fails", () => {
  reject((r) => (r.steps[17].preimage = r.steps[16].preimage));
  reject((r) => r.steps[16].ledger--);
  reject((r) => (r.steps[21].preimage = r.steps[20].preimage));
});
