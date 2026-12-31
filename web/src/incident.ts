import type archive from "../public/yieldblox.json" with { type: "json" };
import { units, cashIssuer } from "./exit-model.ts";
export const historyUrl =
  "https://horizon.stellar.org/trade_aggregations?base_asset_type=credit_alphanum12&base_asset_code=USTRY&base_asset_issuer=GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC&counter_asset_type=credit_alphanum4&counter_asset_code=USDC&counter_asset_issuer=GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN&start_time=1769126400000&end_time=1771718400000&resolution=86400000&limit=60&order=asc";
const pool = "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS";
const ustry = "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC";
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
export async function incident(raw: typeof archive) {
  const { transactions: tx, days } = raw;
  const must = (ok: boolean) => {
    if (!ok) throw Error("Inconsistent mainnet archive");
  };
  must(tx.length === 4 && days.length === 30);
  const account = tx[0].change.from;
  tx.forEach(({ change: c, ledger, time }, i) => {
    const incoming = i % 2 === 0;
    must(
      c.type === "transfer" &&
        c.from === (incoming ? account : pool) &&
        c.to === (incoming ? pool : account) &&
        (incoming
          ? c.asset_code === "USTRY" && c.asset_issuer === ustry
          : i === 1
            ? c.asset_code === "USDC" && c.asset_issuer === cashIssuer
            : c.asset_type === "native"),
    );
    must(
      units(c.amount) > 0n &&
        time.startsWith("2026-02-22T") &&
        (!i || (ledger > tx[i - 1].ledger && time > tx[i - 1].time)),
    );
  });
  days.forEach((day, i) =>
    must(
      +day.timestamp === Date.UTC(2026, 1, 22) - (30 - i) * 86400000 &&
        units(day.counter_volume) > 0n &&
        units(day.close) > 0n &&
        +day.trade_count > 0,
    ),
  );
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(raw)));
  must(
    Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("") ===
      "61080a91124ded84b05ea1ad8e1ce0bd556382f5daa66cbd524082c2ca9977d5",
  );
  const debt = units(tx[1].change.amount);
  const minimum = ceil(ceil(debt * 10n, 9n) * 100n, 95n);
  return {
    debt,
    minimum,
    decision: "HOLD",
    window: (n: 1 | 7 | 30) => {
      const rows = days.slice(-n);
      const trades = rows.reduce((s, r) => s + Number(r.trade_count), 0);
      const volume = rows.reduce((s, r) => s + units(r.counter_volume), 0n);
      return { volume, trades, ratio: Number(debt) / Number(volume) };
    },
  };
}
