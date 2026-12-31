import { test } from "node:test";
import assert from "node:assert/strict";
import { SplitProof } from "../dist/index.js";
const positions = [
  { account: "A", xlm: "100", debt: "65", quote: "100" },
  { account: "B", xlm: "100", debt: "10", quote: "100" },
];
const check = (x = {}) =>
  SplitProof.poolExposure({
    positions,
    together: "200",
    xlmPrice: "1",
    usdcPrice: "1",
    collateralFactor: 9000000,
    liabilityFactor: 9000000,
    shockBps: 0,
    requested: "65",
    ...x,
  });
test("Shared exit and requested credit are exact to one unit", () => {
  assert.equal(check().decision, "WITHIN_SCREEN");
  assert.equal(check({ requested: "65.0000001" }).decision, "LIMIT");
  assert.equal(check({ together: "80" }).decision, "HOLD");
  assert.equal(check({ together: "80" }).limit, "68.4000000");
  assert.equal(check({ together: "80" }).flagged, 0);
});
test("A surplus cannot mask a shortfall in another account", () => {
  const d = check({ shockBps: 1000, requested: "0" });
  assert.equal(d.limit, "126.0000000");
  assert.equal(d.deficit, "2.0000000");
  assert.equal(d.room, "0.0000000");
  assert.equal(d.flagged, 1);
  assert.equal(d.decision, "HOLD");
  assert.equal(check({ shockBps: 10000 }).deficit, "75.0000000");
});
test("Reject duplicate positions, invalid loan amounts, zero prices and invalid haircuts", () => {
  for (const x of [
    { positions: [positions[0], positions[0]] },
    { positions: [] },
    { requested: "1e4" },
    { requested: "1.00000001" },
    { together: "0" },
    { shockBps: -1 },
    { shockBps: 10001 },
    { usdcPrice: "0" },
    { collateralFactor: 10000001 },
  ])
    assert.throws(() => check(x));
});
