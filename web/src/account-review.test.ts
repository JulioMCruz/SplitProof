import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { examples, replayPool, type Observation } from "./pool-reader.ts";
import { matrix, review, toCsv, verifyReport } from "./account-review.ts";
const load = (name: string): Observation =>
  JSON.parse(readFileSync(new URL("../public/pools/" + name + ".json", import.meta.url), "utf8"));
const saved = load("screen-" + examples[0].id),
  second = load("fixed-66293898");
const terms = { account: saved.accounts[0], requested: "10", aprBps: 1000, shockBps: 0 };
test("Fixed v2.1 separates group, borrower and interest on the restricted amount", () => {
  const a = review(saved, terms);
  assert.equal(a.request.available, "8.8885411");
  assert.equal(a.request.reduction, "1.1114589");
  assert.equal(a.interest.grossForegone, "0.0091352");
  assert.equal(a.request.decision, "LIMIT");
  assert.equal(a.aggregate, "WITHIN_SCREEN");
  assert.equal(a.admin, "CDGQFAOSQXRZEEVAXL4CIWNJZJINYOHYRGFRUCWSNIMW2LBOVLUC3CPK");
  assert.equal(review(saved, { ...terms, account: saved.accounts[1] }).request.decision, "WITHIN_SCREEN");
  assert.equal(review(saved, { ...terms, requested: "8.8885411" }).request.decision, "WITHIN_SCREEN");
  assert.equal(review(saved, { ...terms, requested: "8.8885412" }).request.reduction, "0.0000001");
  assert.equal(review(second, terms).request.available, "8.8932675");
  assert.equal(review(saved, { ...terms, shockBps: 3900 }).request.decision, "HOLD");
});
test("Recomputed export binds account, ledger, request, economics and scenario", () => {
  const receipt = { ...saved, scenario: replayPool(saved, 0, "10").model, review: review(saved, terms) };
  assert.equal(verifyReport(receipt).ledger, saved.ledger);
  for (const key of ["account", "proposed", "sharedRoom", "requested"] as const) {
    const changed = structuredClone(receipt);
    changed.review.request[key] = "5";
    assert.throws(() => verifyReport(changed));
  }
  const x = structuredClone(receipt);
  x.review.interest.aprBps = 0;
  assert.throws(() => verifyReport(x));
  assert.throws(() => verifyReport({ ...receipt, review: { ...receipt.review, ledger: 1 } }));
  assert.throws(() => verifyReport({ ...receipt, scenario: undefined }));
  assert.throws(() => verifyReport({ ...receipt, scenario: { ...receipt.scenario, requested: "9" } }));
  assert.equal(verifyReport({ ...saved, scenario: receipt.scenario }).ledger, saved.ledger);
});
test("All 48 counterfactuals match the public table", () => {
  const rows = matrix([saved, second]);
  assert.equal(rows.length, 48);
  assert.equal(rows.filter((r) => r.group !== r.decision).length, 6);
  assert.equal(
    rows.filter((r) => r.shockBps === 3900 && r.decision === "HOLD" && r.group === "HOLD").length,
    24,
  );
  assert.equal(toCsv(rows), readFileSync(new URL("../../docs/requests.csv", import.meta.url), "utf8"));
});
test("No account result for expired or incomplete evidence, inactive pool or bad terms", () => {
  for (const data of [
    { ...saved, at: saved.at + 901 },
    { ...saved, quotes: [] },
    load("screen-" + examples[1].id),
  ])
    assert.throws(() => review(data, terms));
  for (const t of [{ aprBps: -1 }, { aprBps: 10001 }, { account: "missing" }, { requested: "0.00000001" }])
    assert.throws(() => review(saved, { ...terms, ...t }));
});
