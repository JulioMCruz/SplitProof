import { test } from "node:test";
import assert from "node:assert/strict";
import recording from "../public/settlement.json" with { type: "json" };
import { replayTrial } from "./settlement.ts";
import { xdr } from "@stellar/stellar-sdk";
test("both actual fills reconcile token transfers and debt at settlement", () => {
  const [control, guard] = replayTrial(recording);
  assert(control.residual > 20_000_000n);
  assert.equal(guard.residual, 0n);
  assert(guard.ticks < 200 && control.ticks > 200);
  assert(guard.paid >= guard.principal && control.paid < control.principal);
  assert.notEqual(guard.fill.hash, control.fill.hash);
});
for (const [name, change] of Object.entries({
  network: (v: typeof recording) => {
    v.network = "public";
  },
  binary: (v: typeof recording) => {
    v.digest = "0".repeat(64);
  },
  duplicate: (v: typeof recording) => {
    v.steps[5].hash = v.steps[4].hash;
  },
  timing: (v: typeof recording) => {
    v.steps[8].ledger++;
  },
  switched: (v: typeof recording) => {
    v.steps[7].preimage = v.steps[8].preimage;
  },
  omitted: (v: typeof recording) => {
    v.steps.pop();
  },
  stripped: (v: typeof recording) => {
    const x = xdr.InvokeHostFunctionSuccessPreImage.fromXDR(v.steps[7].preimage, "base64");
    v.steps[7].preimage = new xdr.InvokeHostFunctionSuccessPreImage({
      returnValue: x.returnValue,
      events: [],
    }).toXDR("base64");
  },
})) {
  test("receipt replay rejects " + name, () => {
    const copy = structuredClone(recording);
    change(copy);
    assert.throws(() => replayTrial(copy));
  });
}
