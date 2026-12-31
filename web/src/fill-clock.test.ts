import test from "node:test";
import assert from "node:assert/strict";
import { controlPrincipal, cappedPrincipal, projectFill, firstBid, quantity } from "./fill-clock.ts";
test("the same 1% hurdle triggers different bids", () => {
  assert.equal(firstBid(controlPrincipal), 262);
  assert.equal(firstBid(cappedPrincipal), 173);
  assert.equal(projectFill(controlPrincipal, 200).uncovered, null);
  assert.equal(projectFill(cappedPrincipal, 200).uncovered, 0n);
  assert.equal(projectFill(cappedPrincipal, 201).uncovered, 209342n);
  assert.equal(projectFill(controlPrincipal, 262).uncovered, 21700000n);
});
test("no missing fill is presented as a zero shortfall", () => {
  for (const p of [controlPrincipal, cappedPrincipal]) {
    let prior = 0n;
    for (let i = 1; i < 400; i++) {
      const v = projectFill(p, i);
      assert(v.lot <= quantity && v.lot >= prior);
      assert.equal(v.uncovered === null, i < firstBid(p));
      if (v.ready) assert.equal(v.shares + v.uncovered!, p);
      prior = v.lot;
    }
  }
});
test("invalid ticks and debt are rejected", () => {
  for (const t of [NaN, 0, 0.5, -1, 400]) assert.throws(() => projectFill(controlPrincipal, t));
  assert.throws(() => projectFill(0n, 20));
});
