import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import sample from "./market-snapshot.json" with { type: "json" };
import { demand, loansByAsset, usd } from "./demand.ts";
import { inspect, exitStatus, scan, factor, replay, MAX_AGE } from "./watch.ts";

const now = 1_800_000_000;
const unit = 10n ** 18n;
const same = { now: unit, next: unit, effectiveAt: 0 };
const entry = { ...same, checkedAt: now };
const change = { ...same, next: unit + 1n, effectiveAt: now + 20 };
const check = (source = same, copy = entry) => inspect("SNDK", source, copy, now);

test("preserve all 18 decimals to compare the current count and the next dividend", () => {
  assert.equal(factor(unit), "1");
  assert.equal(factor(unit + 1n), "1.000000000000000001");
  assert.equal(check().level, "match");
  assert.equal(check({ ...same, now: unit + 1n, next: unit + 1n }).level, "review");
  assert.equal(check(change).level, "review");
  assert.equal(check(change, { ...change, checkedAt: now }).level, "upcoming");
});

test("a different schedule, cancellation, reverse split or overdue event gets attention", () => {
  const copy = { ...change, checkedAt: now };
  assert.equal(check({ ...change, effectiveAt: now + 19 }, copy).level, "review");
  assert.equal(check(same, copy).level, "review");
  assert.equal(check({ ...change, next: unit / 10n }).level, "review");
  assert.equal(inspect("A", change, copy, now + 20).level, "review");
});

test("missing data and bad clocks cannot return a successful status", () => {
  assert.equal(exitStatus([]), 2);
  assert.equal(exitStatus([check()]), 0);
  assert.equal(exitStatus([check(change)]), 1);
  assert.equal(check(same, { ...entry, checkedAt: now - MAX_AGE }).level, "review");
  for (const checkedAt of [now - MAX_AGE - 1, 0, NaN, now + 999]) {
    assert.equal(exitStatus([check(change), check(same, { ...entry, checkedAt })]), 2);
  }
  assert.equal(inspect("A", undefined, entry, now).level, "check");
  assert.equal(check({ ...change, next: 0n }).level, "check");
  assert.throws(() => scan([{ symbol: "A" }], [], [], now));
});

test("prioritize a count mismatch above announcements and matches", () => {
  const found = scan(["A","B","C"].map(symbol => ({symbol})), [same, change, change],
    [entry, { ...change, checkedAt: now }, entry], now);
  assert.deepEqual(found.map(r => r.symbol), ["C","B","A"]);
});

test("the operator replay distinguishes an oracle pause from matching counts", () => {
  const steps = ([0,120,180] as const).map(t => replay(true,t));
  assert.deepEqual(steps.map(s => s.reading.level), ["review","match","match"]);
  assert.deepEqual(steps.map(s => s.guarded), ["Refuses · $899.10 collateral","Paused · no price","Lends $100"]);
  assert.equal(steps[1]!.plain, "Lends $100");
  assert.equal(replay(false,180).reading.level, "review");
  assert.equal(replay(false,180).guarded, steps[0]!.guarded);
});

test("match collateral by address, exclude dust, reject duplicates and missing debt", () => {
  const row = { marketId: "0x" + "a".repeat(64), collateralAsset: { address: "0xAB" }, state: { borrowAssetsUsd: 10 } };
  const universe = [{symbol:"A",stellar:"CA",origin:"0xab"}];
  const found = loansByAsset([row, { ...row, collateralAsset: {address:"other"} }, { ...row, state: {borrowAssetsUsd: 0.99} }],universe);
  assert.equal(found.get("A")!.length, 1);
  assert.throws(() => loansByAsset([row, row],universe));
  assert.throws(() => loansByAsset([{...row,state:null}],universe));
});

test("recalculate the published figures and count each active market once", () => {
  const stats = demand(sample.rows);
  assert.deepEqual(stats, sample.summary);
  assert.equal(new Set(sample.rows.flatMap(r => r.loans.map(l => l.marketId))).size, stats.markets);
  const words = readFileSync(new URL("../index.html",import.meta.url),"utf8");
  assert.ok(words.includes(usd(stats.total)));
  assert.ok(words.includes((100 * stats.adjusted / stats.total).toFixed(1) + "%"));
  assert.ok(words.includes("Inspect the " + stats.markets + " markets"));
});

test("the alert carries both schedules and never treats a stale discrepancy as fresh", () => {
  const registry = { ...change, checkedAt: now, effectiveAt: now + 30 };
  const report = check(change, registry);
  assert.equal(report.sourceChange?.effectiveAt, now + 20);
  assert.equal(report.registryChange?.effectiveAt, now + 30);
  assert.equal(check(change).registryChange, null);
  assert.equal(exitStatus([check(same, { ...registry, now: unit + 1n, checkedAt: now - MAX_AGE - 1 })]), 2);
});
