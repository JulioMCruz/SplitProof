import assert from "node:assert/strict";
import { test } from "node:test";
import { checks, side, timeline } from "./evidence-data.ts";
import { exposure, paymentCounts, scenario } from "./exposure.ts";
import { RESULTS, isAnswer } from "./home-words.ts";
import type { Holding } from "./holdings.ts";
import { STOCKS } from "./stocks.ts";
import splits from "./recorded.json" with { type: "json" };

test("evidence covers each check exactly once and links only transaction answers to receipts", () => {
  const ids = checks.flatMap(group => group.ids);
  assert.deepEqual(ids.sort(), Object.keys(RESULTS).sort());
  for (const group of checks) {
    assert.ok(group.date && group.ids.length);
    for (const id of group.ids) {
      assert.equal(Boolean(group.receipt), isAnswer(id));
      assert.ok(side(id));
    }
  }
  assert.equal(side("ends-solo"), "Vault alone");
  assert.equal(side("falls-plain"), "20% pause");
});

test("the three links follow the actual decisions of both pools", () => {
  assert.deepEqual(timeline.map(({ hash }) => splits.runs["count-first"].frames.find(f => f.hash === hash)?.outcome), [
    { careful: "went-through", guarded: "no-price" },
    { careful: "not-enough-collateral", guarded: "not-enough-collateral" },
    { careful: "not-enough-collateral", guarded: "went-through" },
  ]);
});

test("the SanDisk report pauses on either incomplete update", () => {
  assert.equal(scenario("count").apparent, "$60,412.80");
  assert.equal(scenario("price").apparent, "$899.10");
  assert.equal(scenario("price").guarded, "Paused");
  assert.equal(scenario("count").guarded, "Paused");
  assert.equal(scenario("both").guarded, "$7,192.80");
});

test("a paid dividend on a different share base is counted for review", () => {
  const night = { held: 1000_0000000n, percent: "0.01", amount: 1000000n, paid: 0, date: "2026-12-01", hash: "" };
  assert.deepEqual(paymentCounts([night, { ...night, amount: 600000n }]), { matched: 1, review: 1 });
  assert.deepEqual(paymentCounts([]), { matched: 0, review: 0 });
});

test("pending changes, adjusted shares and positions without a price are distinct", () => {
  const held: Holding = { stock: STOCKS[0]!, tokens: 2, each: 8, worth: null, next: null, checkedAt: 123, pricedAt: null };
  assert.deepEqual(exposure([held, { ...held, each: 1, worth: 50, next: { each: 2, at: 480 } }]),
    { adjusted: 1, pending: 1, unpriced: 1 });
});
