import assert from "node:assert/strict";
import { test } from "node:test";
import { announced, stocksIn } from "./holdings.ts";
import { STOCK_ISSUER } from "./issuers.ts";

test("a stock counts only when its real issuer made it, and an empty line is left out", () => {
  const line = (asset_code: string, balance: string, asset_issuer = STOCK_ISSUER) => ({
    asset_code,
    asset_issuer,
    balance,
  });
  const found = stocksIn([
    line("SNDK", "0.5000000"),
    line("COST", "2.0000000"),
    line("IBM", "0.0000000"),
    line("AAPL", "9.0000000", "GFAKE"),
  ]);
  assert.deepEqual(found.map(({ stock, tokens }) => [stock.symbol, tokens]), [["COST", 2], ["SNDK", 0.5]]);
});

test("a split is announced until its hour, and only when the number changes", () => {
  const [one, eight] = [10n ** 18n, 8n * 10n ** 18n];
  const at = 1_795_000_000;
  assert.deepEqual(announced({ now: one, next: eight, effectiveAt: at }, (at - 1) * 1000), {
    each: 8,
    at: at * 1000,
  });
  assert.equal(announced({ now: one, next: eight, effectiveAt: at }, at * 1000), null);
  assert.equal(announced({ now: one, next: one, effectiveAt: at }, 0), null);
});
