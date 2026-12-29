import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { BENJI_ISSUER as ISSUER } from "./issuers.ts";
import {
  NoAccount,
  decimal,
  due,
  missed,
  others,
  statement,
  table,
  total,
  units,
  type Statement,
} from "./statement.ts";

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

const ME = "GME";
const BENJI = { asset_code: "BENJI", asset_issuer: ISSUER };
let next = 0;
/** One ledger every five seconds, written as Horizon does. */
const token = (at: string) => `${BigInt(Date.parse(at) / 5_000) << 32n}`;
const payment = (at: string, amount: string, memo: string, more = {}) => ({
  created_at: at,
  ...BENJI,
  from: ISSUER,
  to: ME,
  amount,
  transaction_hash: `tx${++next}`,
  paging_token: token(at),
  id: `op${next}`,
  type: "payment",
  transaction: { memo },
  ...more,
});

/** An account with this balance and these payments, newest first. It answers `failures` times with 503. */
function serve(
  balance: string | null,
  payments: object[],
  failures = 0,
  fund: { paging_token: string }[] = [],
  effects: object[] = [],
) {
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(url);
    if (failures-- > 0) return new Response("", { status: 503 });
    if (url.includes(`/${ISSUER}/`)) {
      const cursor = new URL(url).searchParams.get("cursor");
      const records = fund.filter((one) => !cursor || BigInt(one.paging_token) < BigInt(cursor));
      return Response.json({ _embedded: { records } });
    }
    if (url.includes("/effects")) return Response.json({ _embedded: { records: effects } });
    if (url.includes(`/${ME}/operations`)) return Response.json({ _embedded: { records: payments } });
    if (balance === null) return new Response("", { status: 404 });
    return Response.json({ balances: [{ balance, ...BENJI }, { balance: "9.5000000" }] });
  }) as typeof fetch;
  return asked;
}

// Bought 1,000 shares, was paid, sold 400, was paid again, and once on the shares from before the sale.
const PAYMENTS = [
  payment("2026-12-02T23:00:00Z", "0.1000100", "DIVR 2026-12-02 0.01%"),
  payment("2026-12-01T23:00:00Z", "0.0600060", "DIVR 2026-12-01 0.01%"),
  payment("2026-12-01T18:00:00Z", "400.0000000", "NAV 1.00|LIQ|BENJI|x", { from: ME, to: ISSUER }),
  payment("2026-10-31T23:00:00Z", "0.1000000", "DIVR 2026-10-31 0.01%"),
  payment("2026-10-31T12:00:00Z", "1000.0000000", "NAV 1.00|PUR|BENJI|x"),
  // Another token with the same name, and somebody's text in a payment of lumens.
  payment("2026-10-30T12:00:00Z", "5.0000000", "DIVR 2026-10-30 1%", { asset_issuer: "GFAKE" }),
  payment("2026-10-29T12:00:00Z", "5.0000000", "DIVR 2026-10-29 1%", { asset_code: undefined }),
];
const BALANCE = "600.2600160";
/** The day after the last dividend. */
const NOW = Date.parse("2026-12-03T12:00:00Z");
const read = () => statement(ME, undefined, undefined, NOW);

test("undoes every payment to know what the account held each night", async () => {
  serve(BALANCE, PAYMENTS);
  const told = await read();
  assert.deepEqual(
    told.nights.map(({ date, held, amount }) => [date, decimal(held), decimal(amount)]),
    [
      ["2026-12-02", "600.1600060", "0.1000100"],
      ["2026-12-01", "600.1000000", "0.0600060"],
      ["2026-10-31", "1000.0000000", "0.1000000"],
    ],
  );
  assert.equal(told.whole, true);
  assert.equal(decimal(total(told.nights)), "0.2600160");
});

test("finds the night that was paid on other shares", async () => {
  serve(BALANCE, PAYMENTS);
  const { nights } = await read();
  assert.deepEqual(others(nights).map(({ date }) => date), ["2026-12-02"]);
});

test("tells a night that is missing from a night that paid nobody", async () => {
  const other = (at: string, day: string) => payment(at, "7.0000000", `DIVR ${day} 0.01%`, { to: "GOTHER" });
  serve(BALANCE, PAYMENTS, 0, [
    other("2026-12-01T23:00:00Z", "2026-12-01"),
    payment("2026-11-12T15:00:00Z", "50.0000000", "NAV 1.00|PUR|BENJI|x", { to: "GOTHER" }),
    // Somebody else writes the words of the fund, and the fund pays with another token.
    payment("2026-11-12T14:00:00Z", "1.0000000", "DIVR 2026-11-12 0.01%", { from: "GOTHER", to: ISSUER }),
    payment("2026-11-12T13:00:00Z", "1.0000000", "DIVR 2026-11-12 0.01%", { to: "GOTHER", asset_code: "FAKE" }),
    // This one arrived the next morning.
    other("2026-11-11T06:00:00Z", "2026-11-10"),
    other("2026-10-31T23:00:00Z", "2026-10-31"),
  ]);
  const { quiet } = await read();
  assert.deepEqual([quiet.length, quiet[0]!.date, quiet.at(-1)!.date], [30, "2026-11-30", "2026-11-01"]);
  assert.deepEqual(await missed(quiet), ["2026-11-10"]);
});

test("a day without shares is not a night that is missing", async () => {
  serve("0.0500000", [
    payment("2026-12-02T23:00:00Z", "0.0500000", "DIVR 2026-12-02 0.01%"),
    payment("2026-12-02T12:00:00Z", "500.0000000", "NAV 1.00|LIQ|BENJI|x", { from: ME, to: ISSUER }),
    payment("2026-12-01T12:00:00Z", "500.0000000", "NAV 1.00|PUR|BENJI|x"),
    payment("2026-11-28T12:00:00Z", "100.0100000", "NAV 1.00|LIQ|BENJI|x", { from: ME, to: ISSUER }),
    payment("2026-11-26T23:00:00Z", "0.0100000", "DIVR 2026-11-26 0.01%"),
    payment("2026-11-26T12:00:00Z", "100.0000000", "NAV 1.00|PUR|BENJI|x"),
  ]);
  assert.deepEqual((await read()).quiet.map(({ date }) => date), ["2026-11-27"]);
});

test("dividends that stopped arriving are looked for until yesterday", async () => {
  const last = payment("2026-12-08T15:00:00Z", "50.0000000", "NAV 1.00|PUR|BENJI|x", { to: "GOTHER" });
  serve(BALANCE, PAYMENTS, 0, [last]);
  const told = await statement(ME, undefined, undefined, Date.parse("2026-12-08T16:00:00Z"));
  assert.deepEqual(
    told.quiet.slice(0, 5).map(({ date }) => date),
    ["2026-12-07", "2026-12-06", "2026-12-05", "2026-12-04", "2026-12-03"],
  );
});

test("only the fund pays a dividend, whatever somebody else writes", async () => {
  const [first, ...rest] = PAYMENTS;
  serve(BALANCE, [{ ...first!, from: "GOTHER" }, ...rest]);
  assert.deepEqual((await read()).nights.map(({ date }) => date), ["2026-12-01", "2026-10-31"]);
});

test("a month without a payment stays in the list", async () => {
  serve(BALANCE, PAYMENTS);
  const { months } = await read();
  assert.deepEqual(
    months.map(({ month, nights: count }) => [month, count]),
    [["2026-10", 1], ["2026-11", 0], ["2026-12", 2]],
  );
});

const lines = ({ months }: Statement) =>
  months.map(({ month, start, more, amount, less, end }) => [
    month,
    ...[start, more, amount, less, end].map(decimal),
  ]);

test("every month starts where the last one ended, and the first one with nothing", async () => {
  serve(BALANCE, PAYMENTS);
  assert.deepEqual(lines(await read()), [
    ["2026-10", "0.0000000", "1000.0000000", "0.1000000", "0.0000000", "1000.1000000"],
    ["2026-11", "1000.1000000", "0.0000000", "0.0000000", "0.0000000", "1000.1000000"],
    ["2026-12", "1000.1000000", "0.0000000", "0.1600160", "400.0000000", "600.2600160"],
  ]);
});

test("shares also move without a payment", async () => {
  const kind = (type: string, more = {}) => ({ type, to: undefined, from: undefined, ...more });
  const share = { ...BENJI, amount: "3.0000000" };
  serve(
    "102.0100000",
    [
      // Claimed, moved by a contract, taken back by the issuer, and left for somebody to claim.
      payment("2026-12-02T15:00:00Z", "", "", kind("claim_claimable_balance", { claimant: ME })),
      payment("2026-12-02T14:00:00Z", "", "", {
        ...kind("invoke_host_function"),
        asset_balance_changes: [{ ...share, from: ME, to: "CPOOL" }, { ...share, to: ME, asset_code: "OTHER" }],
      }),
      payment("2026-12-02T13:00:00Z", "5.0000000", "", kind("clawback", { from: ME })),
      payment("2026-12-02T12:00:00Z", "40.0000000", "", {
        ...kind("create_claimable_balance"),
        asset: `BENJI:${ISSUER}`,
        source_account: ME,
      }),
      payment("2026-12-01T23:00:00Z", "0.0100000", "DIVR 2026-12-01 0.01%"),
      payment("2026-12-01T12:00:00Z", "100.0000000", "NAV 1.00|PUR|BENJI|x"),
    ],
    0,
    [],
    [{ type: "account_credited", account: ME, amount: "50.0000000", ...BENJI }],
  );
  assert.deepEqual(lines(await read()), [
    ["2026-12", "0.0000000", "150.0000000", "0.0100000", "48.0000000", "102.0100000"],
  ]);
});

test("the rate is exact, whatever the number of decimals the fund writes", () => {
  const held = units("310619854.2600000");
  assert.equal(decimal(due({ held, percent: "0.011329949" })), "35193.0710715");
  assert.equal(decimal(due({ held: units("100.0000000"), percent: "1" })), "1.0000000");
});

test("the file for a spreadsheet has one line for each payment, with nothing rounded", async () => {
  serve(BALANCE, PAYMENTS);
  const lines = table((await read()).nights).trimEnd().split("\n");
  assert.equal(lines.length, 4);
  assert.match(lines[1]!, /^2026-12-02,2026-12-02T23:00:00.000Z,600.1600060,0.01,0.1000100,0.1000100,tx/);
  assert.ok(lines.every((line) => line.split(",").length === 7));
});

test("an account without BENJI is not asked for its payments", async () => {
  const asked = serve("1.0000000", PAYMENTS);
  const told = await statement(ME, [{ balance: "20.0000000" }]);
  assert.deepEqual([told.shares, told.nights.length, asked.length], [0n, 0, 0]);
});

test("a server that is busy is asked again, and an unknown account is not", async () => {
  serve(BALANCE, PAYMENTS, 1);
  assert.equal((await read()).nights.length, 3);
  const asked = serve(null, []);
  await assert.rejects(read(), NoAccount);
  assert.equal(asked.length, 1);
});
