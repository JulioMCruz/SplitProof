import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { lastNight } from "./night.ts";

const ISSUER = "GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5";
const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

let next = 0;
const payment = (at: string, amount: string, memo?: string, asset_code = "BENJI") => ({
  created_at: at,
  type: "payment",
  asset_code,
  asset_issuer: ISSUER,
  amount,
  to: `G${amount}`,
  transaction_hash: `tx${amount}`,
  paging_token: String(++next),
  transaction: { memo },
});
const night = (day: string) => `DIVR 2026-12-${day} 0.011329949%`;

/** Serve these payments two at a time, the newest first. */
function serve(payments: ReturnType<typeof payment>[]) {
  globalThis.fetch = (async (url: string) => {
    const cursor = new URL(url).searchParams.get("cursor");
    const start = cursor ? payments.findIndex((one) => one.paging_token === cursor) + 1 : 0;
    return Response.json({ _embedded: { records: payments.slice(start, start + 2) } });
  }) as typeof fetch;
}

const PAYMENTS = [
  payment("2026-12-28T10:00:00Z", "999", "NAV 1.00|PUR|BENJI|39d"),
  payment("2026-12-27T23:48:16Z", "0.5", night("27")),
  payment("2026-12-27T23:48:00Z", "7", undefined, "USDPEND"),
  payment("2026-12-27T23:47:50Z", "20.25", night("27")),
  payment("2026-12-27T23:47:40Z", "3", night("27")),
  payment("2026-12-26T23:47:40Z", "100", night("26")),
  payment("2026-12-26T23:47:30Z", "1", night("26")),
  payment("2026-12-20T12:00:00Z", "5"),
];

test("adds up one night and leaves everything else out", async () => {
  serve(PAYMENTS);
  const found = await lastNight(Date.parse("2026-12-28T12:00:00Z"));
  assert.deepEqual(found, {
    paid: Date.parse("2026-12-27T23:48:16Z"),
    date: "2026-12-27",
    rate: 0.00011329949,
    amount: 23.75,
    payments: 3,
    hash: "tx20.25",
    to: "G20.25",
  });
});

test("while a night is being paid, the one before is the last one", async () => {
  serve(PAYMENTS.slice(1));
  const found = await lastNight(Date.parse("2026-12-27T23:48:30Z"));
  assert.deepEqual([found.date, found.amount, found.payments], ["2026-12-26", 101, 2]);
});

test("says so when there is none", async () => {
  serve([payment("2026-12-28T10:00:00Z", "1")]);
  await assert.rejects(lastNight(), /No dividend/);
});
