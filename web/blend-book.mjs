import { Address, Asset, Networks, xdr, scValToNative } from "@stellar/stellar-sdk";
import assert from "node:assert/strict";
import { cashIssuer, decimal, units, pools } from "./src/exit-model.ts";
const XLM = Asset.native().contractId(Networks.PUBLIC);
const USDC = new Asset("USDC", cashIssuer).contractId(Networks.PUBLIC);
export function positions(data) {
  assert.equal(data.network, "public");
  assert.equal(data.pool, pools[0]);
  const events = new Map(data.events.map((e) => [e.user, e]));
  const rates = new Map();
  const borrowers = new Map();
  for (const { raw, last, key } of data.entries) {
    const item = xdr.LedgerEntryData.fromXDR(raw, "base64").contractData;
    const k = xdr.LedgerKey.fromXDR(key, "base64").contractData;
    assert(last <= data.ledger && last > 0);
    assert.equal(Address.fromScAddress(item.contract).toString(), data.pool);
    assert.equal(Address.fromScAddress(k.contract).toString(), data.pool);
    assert.equal(item.key.toXDR("base64"), k.key.toXDR("base64"));
    const [tag, address] = scValToNative(item.key);
    const val = scValToNative(item.val);
    if (tag === "ResData") rates.set(address, val);
    else {
      assert.equal(tag, "Positions");
      assert(events.has(address) && !borrowers.has(address));
      borrowers.set(address, val);
    }
  }
  const result = [];
  for (const [account, v] of borrowers) {
    if (Object.keys(v.collateral).join() !== "0" || Object.keys(v.liabilities).join() !== "1") continue;
    const collateral = (v.collateral[0] * rates.get(XLM).b_rate) / 1000000000000n;
    const debt = (v.liabilities[1] * rates.get(USDC).d_rate + 999999999999n) / 1000000000000n;
    assert(collateral > 0n && debt > 0n);
    const tx = data.events.find((e) => e.user === account && e.asset === USDC)?.tx;
    assert(tx && /^[a-f0-9]{64}$/.test(tx));
    result.push({ account, tx, xlm: decimal(collateral), debt: decimal(debt) });
  }
  assert(result.length >= 2);
  return result;
}
export function query(amount) {
  return (
    "https://horizon.stellar.org/paths/strict-send?" +
    new URLSearchParams({
      source_asset_type: "native",
      source_amount: amount,
      destination_assets: "USDC:" + cashIssuer,
    })
  );
}
export function best(amount, paths) {
  assert(paths.length);
  return paths
    .map((p) => {
      assert.equal(p.source_asset_type, "native");
      assert.equal(p.source_amount, amount);
      assert.equal(p.destination_asset_code, "USDC");
      assert.equal(p.destination_asset_issuer, cashIssuer);
      const n = units(p.destination_amount);
      assert(n > 0n);
      return n;
    })
    .reduce((a, b) => (a > b ? a : b));
}
export function summarize(data) {
  const accounts = positions(data);
  const total = (k) => accounts.reduce((n, a) => n + units(a[k]), 0n);
  const amounts = [...accounts.map((a) => a.xlm), decimal(total("xlm"))];
  const quotes = data.quotes;
  assert.equal(quotes.length, amounts.length);
  assert.equal(new Set(quotes.map((q) => q.ledger)).size, 1);
  assert.equal(quotes[0].ledger, data.ledger);
  const outputs = quotes.map((q, i) => best(amounts[i], q.paths));
  const together = outputs.pop();
  const separate = outputs.reduce((s, n) => s + n, 0n);
  return {
    pool: data.pool,
    ledger: data.ledger,
    quoteLedger: quotes[0].ledger,
    events: data.events.length,
    observed: new Set(data.events.map((e) => e.user)).size,
    accounts: accounts.map((a, i) => ({ ...a, quote: decimal(outputs[i]) })),
    xlm: decimal(total("xlm")),
    debt: decimal(total("debt")),
    separate: decimal(separate),
    together: decimal(together),
    gapUnits: String(separate - together),
    covers: together >= total("debt"),
  };
}
