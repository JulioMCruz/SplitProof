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
const book = {
  positions,
  together: "200",
  xlmPrice: "1",
  usdcPrice: "1",
  collateralFactor: 9000000,
  liabilityFactor: 9000000,
  shockBps: 0,
};
const pair = (entries, args = {}) =>
  SplitProof.poolRequests(
    { ...book, ...args },
    entries.map(([account, requested]) => ({ account, requested })),
  );
test("An aggregate pass can still exceed one borrower's room by a single unit", () => {
  const a = pair([
    ["A", "5.0000001"],
    ["A", "5"],
    ["A", "0.0000001"],
    ["B", "60"],
  ]);
  assert.deepEqual(
    a.results.map((x) => x.decision),
    ["LIMIT", "WITHIN_SCREEN", "LIMIT", "WITHIN_SCREEN"],
  );
  assert.equal(a.results[0].reduction, "0.0000001");
  assert.equal(a.results[0].constrainedBy, "ACCOUNT");
  assert.equal(a.results[2].available, "0.0000000");
  assert.equal(a.sharedRemaining, "0.0000000");
});
test("The first borrower consumes a shared bid and an oversized request reserves nothing", () => {
  const a = pair(
    [
      ["A", "5"],
      ["B", "6"],
      ["B", "5.5"],
    ],
    { together: "100" },
  );
  assert.equal(a.results[1].available, "5.5000000");
  assert.equal(a.results[1].constrainedBy, "SHARED");
  assert.equal(a.results[2].decision, "WITHIN_SCREEN");
  assert.equal(a.sharedRemaining, "0.0000000");
  assert.equal(pair([["B", "1"]], { shockBps: 1000 }).results[0].decision, "HOLD");
});
test("Reject invalid and unknown identities, malformed amounts and empty requests", () => {
  for (const entries of [
    [],
    [["C", "1"]],
    [["A", "-1"]],
    [["A", "1.00000001"]],
    [["A", 1]],
    Array(101).fill(["A", "1"]),
  ])
    assert.throws(() => pair(entries));
  assert.throws(() => pair([["B", "1"]], { positions: [...positions, { ...positions[0], account: "A " }] }));
});
