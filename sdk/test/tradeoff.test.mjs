import test from "node:test";
import assert from "node:assert/strict";
import { SplitProof } from "../dist/index.js";
const sample = {
  standard: "7",
  capped: "4.1868540",
  standardDebt: "2.2050004",
  cappedDebt: "0",
  annualBps: 1000,
  days: 30,
  eventBps: 300,
  recoveryBps: 5000,
};
const model = (x = {}) => SplitProof.creditTradeoff({ ...sample, ...x });
test("compare full precision before rounding", () => {
  const s = model();
  assert.equal(s.creditReduction, "2.8131460");
  assert.equal(s.breakEvenBps, 210);
  assert.equal(model({ eventBps: 209 }).outcome, "FAVOR_STANDARD");
  assert.equal(model({ eventBps: 210 }).outcome, "FAVOR_CAP");
  assert.equal(model({ cost: "0.0100000" }).outcome, "FAVOR_STANDARD");
});
test("a fully recoverable balance cannot imply an avoided loss", () => {
  assert.equal(model({ recoveryBps: 10000 }).breakEvenBps, null);
  assert.equal(model({ standardDebt: "0", capped: "7" }).outcome, "EVEN");
  assert.equal(model({ cappedDebt: "3" }).outcome, "FAVOR_STANDARD");
  assert.equal(model({ eventBps: 0 }).expectedReduction, "0.0000000");
  assert.equal(model({ annualBps: 0 }).breakEvenBps, 0);
});
test("reject invalid rates, precision, horizons and negative costs", () => {
  for (const x of [
    { eventBps: 10001 },
    { days: 0 },
    { recoveryBps: -1 },
    { annualBps: 1.5 },
    { cost: "-1" },
    { capped: "8" },
    { standard: "7.00000001" },
  ])
    assert.throws(() => model(x));
});
