import { test } from "node:test";
import assert from "node:assert/strict";
import { incident } from "./incident.ts";
import archive from "../public/yieldblox.json" with { type: "json" };
test("Turnover is never accepted as a bid, even over thirty days", async () => {
  const s = await incident(archive);
  assert.equal(s.decision, "HOLD");
  assert.equal(s.window(1).volume, 1821328489n);
  assert.equal(s.window(30).volume, 431445721633n);
  const cap = (n: bigint) => (((n * 95n) / 100n) * 9n) / 10n;
  assert(cap(s.minimum - 1n) < s.debt && cap(s.minimum) >= s.debt);
});
test("Reject partial history, a changed close, another issuer or an altered transaction", async () => {
  for (const mutate of [
    (a: typeof archive) => a.days.shift(),
    (a: typeof archive) => (a.days[22].close = "99"),
    (a: typeof archive) => (a.transactions[1].change.asset_issuer = "unknown"),
    (a: typeof archive) => (a.transactions[0].hash = "invalid"),
  ]) {
    const a = structuredClone(archive);
    mutate(a);
    await assert.rejects(incident(a));
  }
});
