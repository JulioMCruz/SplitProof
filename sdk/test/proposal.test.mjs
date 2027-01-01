import { test } from "node:test";
import assert from "node:assert/strict";
import { SplitProof as S } from "../dist/index.js";
test("The example returns isolated request objects with stable amounts", () => {
  const a = S.exampleIntent(),
    b = S.exampleIntent(1);
  a.accounts.reverse();
  assert.notDeepEqual(a.accounts, b.accounts);
  assert.equal(b.account, b.accounts[1]);
  assert.equal(a.mode, "example");
  assert.equal(a.amount, "10.0000000");
});
test("SDK snapshot digest is stable across object order and detects changed positions", async () => {
  const x = await S.observationHash({ a: [1, 2], b: 3 });
  assert.equal(x, await S.observationHash({ b: 3, a: [1, 2] }));
  assert.notEqual(x, await S.observationHash({ a: [2, 1], b: 3 }));
});
test("Consumer rejects unsigned reports and unsupported request formats", async () => {
  const intent = S.exampleIntent();
  await assert.rejects(S.verifyProposal({ proposal: {}, snapshot: {} }, intent));
  await assert.rejects(S.fetchProposal({ ...intent, amount: "-5" }));
  await assert.rejects(S.signReview({ proposal: {}, snapshot: {} }, intent, {}));
});
