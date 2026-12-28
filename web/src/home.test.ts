// The home page opens on a real run, and says only what that run did.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import recorded from "./fund-recorded.json" with { type: "json" };
import { CASES, DAY, LOAN, type Receipt } from "./fund.ts";
import {
  ANSWERS,
  DOING,
  ROWS,
  STEPS,
  count,
  fresh,
  kept,
  land,
  named,
  nightWords,
  reached,
  sentence,
  tally,
  type Run,
} from "./home-words.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const words = html.replace(/\s+/g, " ");
const run: Run = recorded;
const cases: Record<string, Receipt[]> = recorded.cases;

test("the page opens on a run recorded on testnet, with a receipt in every cell", () => {
  const cells = [
    ...ROWS.flatMap((row) => [run.receipts[row]?.plain, run.receipts[row]?.vault]),
    ...CASES.map((one) => cases[one]),
  ];
  for (const cell of cells) {
    assert.ok(cell?.length);
    for (const { hash } of cell) assert.match(hash, /^[0-9a-f]{64}$/);
  }
});

test("the page shows the same numbers before its code runs", () => {
  for (const side of ["plain", "vault"] as const) {
    assert.ok(html.includes(`data-field="number">${tally(side, "compare", run).number}<`));
  }
  assert.ok(html.includes(`+${count(kept(run))}</mark>`));
  assert.ok(html.includes(`>${sentence("compare", run)}</p>`));
});

test("the page gives the loan, the fall and the approval of the real runs", () => {
  const loan = `$${LOAN.toLocaleString("en-US")}`;
  for (const text of [words, DOING.borrow, sentence("borrow", run)]) assert.ok(text.includes(loan));
  const fall = `${(100 * (1 - DAY.after / DAY.before)).toFixed(2)}%`;
  assert.equal(words.split(`−${fall}`).length - 1, CASES.length);
  assert.ok(words.includes(`fell ${fall} in a day`));
  assert.ok(html.includes(`testnet/tx/${run.receipts.deposit!.vault![0]!.hash}`));
});

test("the README links the same runs", () => {
  const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  const hashes = ROWS.flatMap((row) => Object.values(run.receipts[row]!).flat());
  for (const { hash } of [...hashes, ...Object.values(cases).flat()]) assert.ok(readme.includes(hash), hash);
});

test("each day has one receipt for every time somebody tried to liquidate", () => {
  for (const one of CASES) {
    const tried = cases[one]!.filter(({ name }) => name === "Liquidation");
    assert.equal(tried.length, ANSWERS[one].length, one);
  }
  const names = (one: "dividend" | "crash") =>
    named(cases[one]!, ANSWERS[one]).flatMap(({ name }) => (name?.startsWith("Liq") ? name : []));
  assert.deepEqual(names("crash"), ["Liquidation, done"]);
  assert.deepEqual(names("dividend"), ["Liquidation, refused", "Liquidation, refused"]);
});

test("a step counts once both loans took it", () => {
  let live = fresh("2026-12-28", 1_000);
  const hash = "0".repeat(64);
  const seen = ROWS.map((row) => {
    live = land(live, { row, side: "plain", receipt: { hash } });
    const half = reached(live);
    const shares = row === "dividend" ? 1_001 : undefined;
    live = land(live, { row, side: "vault", receipt: { hash }, ...(shares && { shares }) });
    return [half, reached(live)];
  });
  assert.deepEqual(seen, [
    [null, null],
    [null, "borrow"],
    ["borrow", "dividend"],
    ["dividend", "dividend"],
    ["dividend", "payback"],
  ]);
  assert.equal(kept(live), 1);
  assert.equal(STEPS.at(-1), "compare");
});

test("a night is the last one for a day, and then goes by its date", () => {
  const paid = Date.parse("2026-12-27T23:48:16Z");
  const night = { paid, date: "2026-12-27", amount: 121_124.25, payments: 1_021, hash: "" };
  assert.deepEqual(nightWords(night, paid + 20 * 3_600_000), {
    when: "Last night on Stellar",
    amount: "121,124 BENJI",
    who: "in 1,021 payments on December 27",
  });
  assert.equal(nightWords(night, paid + 25 * 3_600_000).when, "BENJI's dividend on Stellar");
});
