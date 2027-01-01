import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buyerCost, readCurve, unit } from "./buyer-cost.ts";
const csv = readFileSync(new URL("../public/blend-curve.csv", import.meta.url), "utf8");
const fills = readCurve(csv);
test("same 20 units of starting collateral, full debt paid at each tick", () => {
  assert.equal(fills.length, 200);
  assert.equal(fills[159].acquired, 16n * unit);
  assert.equal(fills[199].acquired, 20n * unit);
  assert.throws(() => readCurve(csv.replace("8550", "9550")));
  assert.throws(() => readCurve(csv.trimEnd()));
});
test("at the shock mark both buyers lose even if the vault costs less per token", () => {
  const r = buyerCost(fills[159], 4000000n);
  assert.equal(r.best, "pass");
  assert.equal(r.vault.pnl, -2n * unit);
  assert.ok(r.delta > 0n && r.priceDiff > 0n);
});
test("later auction reverses the advantage even with a rebound", () => {
  const x = buyerCost(fills[159], 6000000n);
  assert.equal(x.best, "vault");
  assert.equal(x.vault.pnl, 2n * unit);
  const y = buyerCost(fills[199], 6000000n);
  assert.equal(y.best, "auction");
  assert.equal(y.parity, null);
  assert.ok(y.priceDiff < 0n);
  assert.equal(fills.find((f) => buyerCost(f, 6000000n).priceDiff < 0n)?.tick, 172);
});
test("costs on each side and zero-return boundary", () => {
  const f = fills[159];
  const r = buyerCost(f, 6000000n);
  assert.equal(buyerCost(f, 6000000n, r.delta).best, "tie");
  assert.equal(buyerCost(f, 6000000n, r.delta + 1n).best, "auction");
  assert.equal(buyerCost(f, 6000000n, r.delta + 1n, 2n).best, "vault");
  assert.equal(buyerCost(f, 5000000n).vault.pnl, 0n);
  assert.throws(() => buyerCost(f, -1n));
  assert.throws(() => buyerCost(f, 0n, -1n));
  assert.throws(() => buyerCost({ ...f, acquired: 0n }, 0n));
});
