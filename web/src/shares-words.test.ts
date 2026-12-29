import assert from "node:assert/strict";
import { test } from "node:test";
import { adds, agree, dayOf, dollars, inYear, missing, money, monthOf, onBar, since, whole, wrong } from "./shares-words.ts";
import { units, type Month, type Night } from "./statement.ts";

const night = (date: string, amount: string, held = "1000.0000000", percent = "0.01"): Night => ({
  date,
  paid: Date.parse(`${date}T23:00:00Z`),
  held: units(held),
  percent,
  amount: units(amount),
  hash: "tx",
});
const NIGHTS = [
  night("2026-12-02", "0.1000000"),
  night("2026-12-01", "0.4000000"),
  night("2025-11-21", "0.1000000"),
];

test("a payment of less than a cent is still a number", () => {
  assert.equal(dollars(units("0.0011330")), "$0.0011");
  assert.equal(dollars(units("3041274.8568493")), "$3,041,274.86");
  assert.equal(dollars(0n), "$0.00");
  assert.equal(money(4.5), "$4.50");
  assert.equal(onBar(units("9999.9900000")), "$9,999.99");
  assert.equal(onBar(units("247330.1000000")), "$247K");
});

test("says how many nights, since when, and how much this year", () => {
  assert.equal(since(NIGHTS, true), "in 3 nights, since November 21, 2025");
  assert.equal(since(NIGHTS.slice(2), false), "in 1 night, since November 21, 2025, and more before that");
  assert.deepEqual(inYear(NIGHTS), { year: "2026", amount: units("0.5000000") });
  assert.equal(dayOf("2026-12-27"), "Dec 27, 2026");
});

test("says which nights do not match, and nothing when all do", () => {
  const { say, other, see } = agree(NIGHTS);
  assert.match(say, /^2 of 3 nights match/);
  assert.match(other, /^1 was paid on another number of shares/);
  assert.equal(see, "See it");
  assert.deepEqual(agree(NIGHTS.slice(2)).see, "");
  assert.match(agree([NIGHTS[0]!, NIGHTS[2]!]).say, /^All 2 nights match/);
});

test("a month is whole only from its first day to its last", () => {
  const month = (name: string) => ({ month: name, amount: 0n, nights: 1 });
  const today = new Date("2026-12-29T12:00:00Z");
  assert.equal(whole(month("2025-11"), NIGHTS, today), false);
  assert.equal(whole(month("2026-05"), NIGHTS, today), true);
  assert.equal(whole(month("2026-12"), NIGHTS, today), false);
  assert.equal(monthOf("2025-11", true), "Nov ’25");
  assert.equal(monthOf("2026-01", false), "Jan ’26");
  assert.equal(monthOf("2026-02", false), "Feb");
});

test("knows an address from a mistake, a contract and a secret key", () => {
  const letters = "A".repeat(55);
  assert.equal(wrong(`G${letters}`), null);
  assert.match(wrong(`S${letters}`)!, /^That is a secret key, so this page has erased it/);
  assert.match(wrong(`C${letters}`)!, /starts with G/);
  assert.match(wrong("hello")!, /^That is not a Stellar address/);
});

test("says which nights are missing, and why the others are not", () => {
  assert.equal(missing([], 0), "No night is missing.");
  assert.equal(
    missing([], 6),
    "No night is missing: on the 6 days without a payment, the fund paid nobody.",
  );
  assert.match(missing(["2026-11-10"], 6), /not this one on one day: Nov 10, 2026\.$/);
  const five = ["2026-11-10", "2026-11-09", "2026-11-08", "2026-11-07", "2026-11-06"];
  assert.match(missing(five, 6), /on 5 days: Nov 10, 2026; Nov 9, 2026; Nov 8, 2026; and 2 more\.$/);
});

test("says where the shares came from, only when it can know", () => {
  const month = (start: string): Month => ({
    month: "2025-11",
    start: units(start),
    more: 0n,
    amount: 1n,
    nights: 1,
    less: 0n,
    end: units(start) + 1n,
  });
  assert.match(adds([month("0.0000000")], true), /^It all adds up/);
  assert.equal(
    adds([month("529.7400000")], true),
    "It already held 529.74 shares when these records start, in November 2025.",
  );
  assert.equal(adds([month("0.0000000")], false), "");
  assert.equal(adds([], true), "");
});
