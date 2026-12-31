import { test } from "node:test";
import assert from "node:assert/strict";
import { SplitProof as sdk } from "@splitproof/sdk";
import report from "@splitproof/sdk/sample" with {type:"json"};

const request = { asset: "SPY", collateralUSD: 50, requestedLoan: 35 };

test("19-receipt recording: signed input, fixed decimals and aggregate limit", async () => {
  assert.equal(sdk.assets.length, 47);
  assert.ok(await sdk.verify(report, "SPY"));
  const result = await sdk.replay(request, report);
  assert.equal(result.mode, "replay");
  assert.equal(result.advisoryOnly, true);
  assert.equal(result.decision, "REJECT");
  assert.equal(result.reason, "INSUFFICIENT_EXIT_LIQUIDITY");
  assert.equal(result.quotedUSDC, "4.8147232");
  assert.equal(result.maximumCredit, "4.3332508");
  assert.equal((await sdk.replay({...request, requestedLoan: 4}, report)).decision, "PASS");
  const second = await sdk.replay({...request, requestedLoan: 1, existingDebt: 4}, report);
  assert.equal(second.decision, "REJECT");
  assert.equal(second.availableCredit, "0.3332508");
  assert.equal((await sdk.replay({...request, requestedLoan: "4.3332508"}, report)).decision, "PASS");
  assert.equal((await sdk.replay({...request, requestedLoan: "4.3332509"}, report)).decision, "REJECT");
  assert.equal((await sdk.replay({...request, existingDebt: 5}, report)).availableCredit, "0.0000000");
});

test("signed sales use exact sizes and never interpolate", async () => {
  for (const sale of report.sales) {
    const result = await sdk.replay({...request, collateralUSD: sale.usd}, report);
    assert.equal(result.quotedUSDC, sale.out);
  }
  for (const change of [{asset:"XXX"},{collateralUSD:51},{existingDebt:-1},{requestedLoan:0},
    {requestedLoan:"4.00000001"},{requestedLoan:1e-8},{requestedLoan:NaN},{requestedLoan:"2e1"},
    {requestedLoan:Infinity},{existingDebt:null},{requestedLoan:1n}]) {
    await assert.rejects(sdk.evaluate({...request, ...change}));
  }
});

test("reject substitutions, bad signatures and missing reports", async () => {
  const changed = structuredClone(report);
  changed.sales[1].out = "200.0000000";
  for (const r of [changed, null, {}, {...report, network:"testnet"}, {...report,signature:""}, {...report,keyId:""}]) {
    const result = await sdk.replay(request, r);
    assert.equal(result.decision, "HOLD");
    assert.equal(result.verified, false);
    assert.equal(result.report, null);
    assert.equal(result.maximumCredit, null);
  }
  assert.equal(await sdk.verify(report, "QQQ"), false);
  assert.equal((await sdk.evaluate({...request, asset: "QQQ"}, report)).reason, "INVALID_REPORT");
});

test("a verified historical signature cannot bypass the 60-second window", async t => {
  t.mock.timers.enable({apis:["Date"],now:(report.started-1)*1000});
  assert.equal((await sdk.evaluate(request, report)).reason, "FUTURE_REPORT");
  t.mock.timers.tick(60000);
  const ok = await sdk.evaluate(request, report);
  assert.equal(ok.mode, "live");
  assert.equal(ok.expiresAt, report.started + 60);
  assert.equal(ok.decision, "REJECT");
  t.mock.timers.tick(1000);
  const expired = await sdk.evaluate(request, report);
  assert.equal(expired.reason, "EXPIRED");
  assert.equal(expired.decision, "HOLD");
  assert.equal(expired.maximumCredit, null);
  assert.ok(expired.verified);
});

test("network errors and wrong document types fail closed without retrying stale data", async t => {
  const fake = t.mock.method(globalThis, "fetch", async () => {throw Error("offline")});
  assert.equal((await sdk.evaluate(request)).reason, "SOURCE_UNAVAILABLE");
  await assert.rejects(sdk.coverage());
  fake.mock.mockImplementation(async () => Response.json(report));
  await assert.rejects(sdk.coverage());
  assert.equal(fake.mock.calls[0].arguments[0], "https://splitproof.cc/api/markets?asset=SPY");
  assert.equal(fake.mock.calls[0].arguments[1].redirect, "error");
  fake.mock.mockImplementation(async () => new Response(null,{status:503}));
  assert.equal((await sdk.evaluate(request)).decision,"HOLD");
});

test("changing application state during async verification cannot change the result", async () => {
  const saved = structuredClone(report), draft = {...request};
  const job = sdk.replay(draft, saved);
  saved.sales[1].out = "500.0000000";
  draft.requestedLoan = 1;
  const result = await job;
  assert.equal(result.report.sales[1].out, "4.8147232");
  assert.equal(result.decision, "REJECT");
});
