import { test } from "node:test";
import assert from "node:assert/strict";
import book from "./public/blend-book.json" with { type: "json" };
import summary from "./src/observed-book.json" with { type: "json" };
import { summarize } from "./blend-book.mjs";
test("Fixed v2.1 positions and all quotes are from the same ledger", () => {
  const result = summarize(book);
  assert.deepEqual(result, summary);
  assert.equal(result.ledger, result.quoteLedger);
  assert.equal(result.accounts.length, 3);
  assert.equal(result.gapUnits, "27683");
  assert.equal(result.covers, true);
});
for (const [label, mutate] of [
  ["mixed ledgers", (s) => s.quotes[0].ledger++],
  ["old position snapshot vs later quotes", (s) => s.ledger--],
  ["wrong USDC issuer", (s) => (s.quotes[0].paths[0].destination_asset_issuer = "other")],
  ["wrong combined quantity", (s) => (s.quotes.at(-1).paths[0].source_amount = "1.0000000")],
  ["duplicated borrower", (s) => s.entries.push(s.entries.at(-1))],
  ["missing RPC evidence", (s) => s.entries.splice(0, 1)],
  ["wrong pool", (s) => (s.pool = "unknown")],
  ["missing route", (s) => (s.quotes[1].paths = [])],
  ["wrong asset", (s) => (s.quotes[0].paths[0].source_asset_type = "credit_alphanum4")],
]) {
  test("Mainnet control refuses " + label, () => {
    const v = structuredClone(book);
    mutate(v);
    assert.throws(() => summarize(v));
  });
}
