import assert from "node:assert/strict";
import { test } from "node:test";
import run from "./late-run.json" with { type: "json" };
import { replay, verifyLate } from "./late-check.ts";
import { inspect } from "./watch.ts";

test("recording contains the price gap, three paired loans and recovery", () => {
  const v = replay(run);
  for (const side of ["careful", "guarded"]) {
    assert.equal(v[5][side].collateral, 100_000_000n);
    assert.equal(v[5][side].debt / 10_000_000n, 4000n);
    assert.equal(v[13][side].debt / 10_000_000n, side === "careful" ? 4200n : 4100n);
  }
  assert.ok(v[9].oracle_status > 0);
  assert.equal(v[11].oracle_status, 0);
  assert.ok(run.steps[9].time - run.steps[6].time >= run.reportTarget);
  assert.ok(run.steps[11].time - run.steps[9].time >= run.reviewTarget);
});

test("the alert is a local observation inside the gap, and counts can match during a pause", () => {
  assert.deepEqual(run.samples.map(s => s.level), ["match","review","match"]);
  const alert = run.samples[1];
  assert.equal(alert.effectiveAt, run.steps[6].time);
  assert.ok(alert.observed >= alert.effectiveAt*1000 && alert.observed < run.steps[9].time*1000);
  assert.ok(run.samples[2].ledgerTime >= run.steps[9].time && run.samples[2].ledgerTime < run.steps[11].time);
  for (const s of run.samples) {
    const count = (n: string) => ({now: BigInt(n)*10n**18n, next: BigInt(n)*10n**18n, effectiveAt: 0});
    assert.equal(inspect("SNDK", count(s.source), {...count(s.registry), checkedAt:s.ledgerTime},
      Math.floor(s.observed/1000)).level, s.level);
  }
});

test("swapped answers, duplicate receipts and changed timestamps fail before network access", async () => {
  for (const field of ["preimage","hash","time"] as const) {
    const copy = structuredClone(run);
    Object.assign(copy.steps[10], { [field]: copy.steps[7][field] });
    await assert.rejects(verifyLate(copy), /Unexpected receipt/);
  }
});
