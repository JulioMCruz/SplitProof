// The home page opens on a real run, and says only what that run did.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { crashDay } from "./crash-day.ts";
import recorded from "./fund-recorded.json" with { type: "json" };
import { CASES, DAY, LENT, LOAN, type Case, type Receipt } from "./fund.ts";
import {
  ANSWERS,
  DOING,
  NOTE,
  NO_RECEIPT,
  RESULTS,
  ROWS,
  STEPS,
  TODAY,
  YEAR,
  balances,
  checked,
  count,
  fresh,
  kept,
  land,
  named,
  nightWords,
  reached,
  sentence,
  freshDay,
  goOn,
  linesDay,
  loanStep,
  reachedDay,
  saved,
  splitReceipts,
  viewDay,
  viewNight,
  viewSolo,
  type Found,
  type Large,
  type Run,
  todayFrom,
  tokenWords,
  whyDay,
} from "./home-words.ts";
import { lends } from "./pool.ts";
import splits from "./recorded.json" with { type: "json" };
import type { Run as SplitRun } from "./run.ts";
import { AFTER, BEFORE, type Pool } from "./stage.ts";
import { vaultAlone } from "./vault-alone.ts";
import { ending, said } from "./words.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const words = html.replace(/\s+/g, " ");
const run = recorded as unknown as Run;
const large = recorded.whole as unknown as Large;
const solo = vaultAlone();
const cases = recorded.cases as Record<Case, Receipt[]>;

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
  const { tally, more, say, paid, sold } = viewDay("compare", large);
  for (const side of ["plain", "vault"] as const) {
    const { number, unit } = tally(side);
    assert.ok(html.includes(`data-field="number">${number}<`), number);
    assert.ok(html.includes(`data-field="unit">${unit}<`), unit);
  }
  const alone = viewSolo("compare", false, solo, large);
  assert.ok(alone.paid && alone.sold && html.includes('class="loan paid sold" id="solo"'));
  for (const field of ["number", "unit", "why"] as const) assert.ok(html.includes(`data-field="${field}">${alone[field]}<`), alone[field]);
  assert.ok(html.includes(`${more}</mark>`));
  assert.ok(html.includes(`>${say}</p>`));
  assert.ok(paid && sold && html.includes('class="loan paid sold" id="plain"'));
});

test("the page gives the loan, the fall and the approval of the real runs", () => {
  const loan = `$${LOAN.toLocaleString("en-US")}`;
  for (const text of [words, DOING.borrow!, sentence("borrow", run)]) assert.ok(text.includes(loan));
  assert.ok(words.includes(`The large dividend lends $${DAY.loan.toLocaleString("en-US")}`));
  const fall = `${(100 * (1 - DAY.after / DAY.before)).toFixed(2)}%`;
  assert.equal(words.split(`−${fall}`).length - 1, CASES.length);
  assert.ok(words.includes(`fell ${fall} in a day`));
  assert.ok(html.includes(`testnet/tx/${run.receipts.deposit!.vault![0]!.hash}`));
});

test("the crash on the day of a dividend is on the page and in docs/RECEIPTS.md", () => {
  const { receipts: steps, contracts, ending, waited } = crashDay();
  const list = readFileSync(new URL("../../docs/RECEIPTS.md", import.meta.url), "utf8");
  for (const { hash, name } of steps) assert.ok(list.includes(hash), name);
  for (const one of ["vault", "oracle", "pool"] as const) assert.ok(list.includes(contracts[one]), one);
  const hash = (name: string) => steps.find((step) => step.name === name)!.hash;
  for (const name of ["Fall", "New price", "Liquidation", "Lender"]) assert.ok(words.includes(hash(name)), name);
  assert.ok(words.includes(`$${count(ending.lender)}`));
  assert.deepEqual(waited, ["closing", "value-moved"]);
});

test("the vault alone ends between the other two, and its receipts are in docs/RECEIPTS.md", () => {
  const list = readFileSync(new URL("../../docs/RECEIPTS.md", import.meta.url), "utf8");
  for (const { hash, name } of solo.receipts) assert.ok(list.includes(hash), name);
  for (const one of ["vault", "oracle", "pool"] as const) assert.ok(list.includes(solo.contracts[one]), one);
  assert.ok(large.ends.plain! < solo.ends && solo.ends < large.ends.vault!);
  // The same loan and the same sale as in Blend alone.
  assert.equal(count(solo.sale), count(large.sale));
  assert.equal(count(solo.paid), count(large.paid));
});

test("while a run is live, the vault alone keeps its recorded end and says so", () => {
  for (const step of [null, ...STEPS.large]) {
    const { number, unit, why, paid, sold } = viewSolo(step, true, solo, large);
    assert.equal(number, `$${count(solo.ends)}`);
    assert.ok(/recorded/.test(unit) && /^Not part of your run/.test(why) && paid && sold);
  }
  assert.deepEqual(
    [null, ...STEPS.large].map((step) => viewSolo(step, false, solo, large).number),
    [large.came, large.came, solo.sale, solo.kept, solo.ends].map((one, at) => `${[2, 3].includes(at) ? "" : "$"}${count(one)}`),
  );
});

test("docs/RECEIPTS.md links the same runs", () => {
  const receipts = readFileSync(new URL("../../docs/RECEIPTS.md", import.meta.url), "utf8");
  const hashes = ROWS.flatMap((row) => Object.values(run.receipts[row]!).flat());
  hashes.push(...Object.values(cases).flat(), ...recorded.liquidation.receipts, ...(recorded.alone.receipts as Receipt[]), ...large.receipts);
  for (const { hash } of hashes) assert.ok(receipts.includes(hash), hash);
});

test("each day has one receipt for every time somebody tried to liquidate", () => {
  const tries = (one: Case, side: "plain" | "vault") =>
    named(cases[one]!, side, ANSWERS[one][side]).flatMap(({ name }) => (/^(Auction|Refused|Liq)/.test(name!) ? name : []));
  assert.deepEqual(tries("dividend", "plain"), ["Auction started"]);
  assert.deepEqual(tries("dividend", "vault"), ["Refused, no price", "Refused, the loan is healthy"]);
  assert.deepEqual(tries("crash", "vault"), ["Auction started"]);
  assert.deepEqual(tries("mismatch", "vault"), ["Refused, no price", "Refused, no price"]);
  // The runs that go on until the lender is paid say who bought, too.
  for (const [receipts, side] of [[recorded.alone.receipts, "plain"], [recorded.liquidation.receipts, "vault"]] as const) {
    const names = named(receipts as Receipt[], side, ["went-through"]).map(({ name }) => name);
    assert.ok(names.indexOf("Auction started") < names.indexOf("Sold"), side);
  }
  // Where Blend alone has no receipts, the page says why.
  for (const one of CASES) assert.equal(one in NO_RECEIPT, named(cases[one]!, "plain").length === 0, one);
});

test("the four cases give the numbers of the recorded runs", () => {
  const cell = (one: string, side: string) =>
    new RegExp(`data-case="${one}".*?data-side="${side}">(.*?)</td>`).exec(words)![1];
  const { alone, liquidation } = recorded;
  for (const [side, back] of [["Blend alone", alone.lender], ["With SplitProof", liquidation.ending.lender.dollars]] as const) {
    assert.ok(cell("crash", side)!.includes(`$${count(back)} of $${LENT.day.toLocaleString("en-US")}`));
  }

  const split = splits.runs["count-first"] as SplitRun;
  const short = (pool: Pool) => ending(pool, split.frames.at(-1)!, split);
  assert.ok(cell("split", "Blend alone")!.includes(`${short("careful").amount} ${short("careful").unit}`));
  assert.ok(cell("split", "With SplitProof")!.includes(`${short("guarded").amount} ${short("guarded").unit}`));
  assert.ok(words.includes(`−${(100 * (1 - AFTER.price / BEFORE.price)).toFixed(2)}%`));
  for (const [side, pool] of [["plain", "careful"], ["vault", "guarded"]] as const) {
    const tried = split.frames.filter(({ outcome }) => outcome);
    const names = splitReceipts(split.frames, side).map(({ name }) => name);
    assert.deepEqual(names, ["Loan", ...tried.map((frame) => said(pool, frame, split))]);
  }
});

test("the results that the page reads again are the ones it gives", () => {
  const given = [...words.matchAll(/data-result="([^"]+)">(.+?) <small>/g)].map(([, one, text]) => [one, text]);
  assert.deepEqual(given, Object.entries(RESULTS));
  assert.ok(words.includes(`${given.length} results to compare`));
  assert.equal(RESULTS["ends-plain"], `$${count(large.ends.plain!)}`);
  assert.equal(RESULTS["ends-vault"], `$${count(large.ends.vault!)}`);
  assert.equal(RESULTS["night-plain"], count(run.returned.plain));
  assert.equal(RESULTS["night-vault"], count(run.returned.vault));
  assert.equal(RESULTS["fund-plain"], count(kept(run)));
  assert.equal(RESULTS["crash-plain"], `$${count(recorded.alone.lender)}`);
  assert.equal(RESULTS["crash-vault"], `$${count(recorded.liquidation.ending.lender.dollars)}`);
});

test("a token is worth its shares, and around a split there is no price", () => {
  assert.deepEqual(tokenWords(8, 699.48), ["$87.44", "8", "$699.48"]);
  assert.deepEqual(tokenWords(1.003984, 741.4549), ["$738.51", "1.003984", "$741.45"]);
  assert.deepEqual(tokenWords(8, null), ["Waiting", "8", "No price for now"]);
  for (const symbol of TODAY) assert.ok(html.includes(`data-stock="${symbol}"`), symbol);
});

test("the prices of today say how old they are", () => {
  const ago = (minutes: number) => /is from (.*) ago/.exec(todayFrom(0, minutes * 60_000))![1];
  assert.deepEqual([0, 1, 45, 180].map(ago), ["less than a minute", "1 minute", "45 minutes", "3 hours"]);
});

test("the loan on a stock says what the pool lent and what it refused", () => {
  assert.deepEqual(loanStep(0, "Borrowed $100.00")[0], "Borrowed $100.00");
  assert.deepEqual(loanStep(1, "Asked for $366.35 more, just past the limit: refused")[0], "Refused $366.35 more");
  assert.deepEqual(loanStep(2, "Paid back, stock returned")[0], "Paid back");
  // Before the page reads the pool, it gives the two limits for the price in its own table.
  const [, share, many, token] = /data-stock="SNDK">.*?\$([\d.]+)<.*?>(\d+)<.*?\$([\d.]+)</s.exec(html)!;
  assert.equal(Number(share) * Number(many) - Number(token) < 0.1, true);
  assert.ok(html.includes(`data-live="limit">$${lends(Number(token)).toFixed(2)}<`));
  assert.ok(html.includes(`data-live="alone">$${lends(Number(token) / Number(many)).toFixed(2)}<`));
});

test("a live run keeps the end of the recorded day in sight", () => {
  assert.equal(whyDay("plain", "borrow", true, large), "The recorded day ended at $11,274.56");
  assert.equal(whyDay("vault", null, true, large), "The recorded day ended at $11,991.49, +$716.93");
  assert.equal(whyDay("vault", "fall", false, large), "");
  for (const side of ["plain", "vault"] as const) assert.ok(html.includes(`>${whyDay(side, "compare", false, large)}</p>`));
});

test("both pages have the switch, and the dark theme changes every color that is not yellow", () => {
  for (const [page, style] of [["index.html", "home.css"], ["splits.html", "style.css"]] as const) {
    const file = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
    assert.ok(file.includes('id="theme"') && file.indexOf("theme.js") < file.indexOf('type="module"'), page);
    const css = `\n${readFileSync(new URL(style, import.meta.url), "utf8")}`;
    const colors = (theme: string) =>
      [...css.split(`${theme} {`)[1]!.split("}")[0]!.matchAll(/--([\w-]+): #/g)].map(([, name]) => name!);
    const yellow = /paid|counted/;
    const light = colors("\n:root").filter((name) => !yellow.test(name));
    assert.deepEqual(light.sort(), colors('[data-theme="dark"]').sort(), style);
  }
});

test("a check says how many results match, and which ones have no answer", () => {
  const [yes, no] = [{ right: true, found: "1" }, { right: false, found: "2" }];
  assert.equal(checked([yes, yes]), "All 2 match what Stellar has right now.");
  assert.equal(checked([yes, no]), "1 of 2 match. The others changed since the run was recorded.");
  assert.equal(checked([yes, null]), "1 of 2 match. Stellar did not answer for 1.");
});

test("the final balances say whether they still match", () => {
  const [one, two, three] = ["$1.00", "$2.00", "$3.00"].map((found) => ({ right: true, found })) as [Found, Found, Found];
  assert.equal(balances([one, two]), "The recorded accounts have $1.00 and $2.00 on Stellar now. They match.");
  assert.equal(balances([one, two, three]), "The recorded accounts have $1.00, $2.00 and $3.00 on Stellar now. They match.");
  assert.match(balances([one, { ...two, right: false }]), /changed since/);
});

test("the page gives what the lists of real dividends add up to", () => {
  const list = (name: string) =>
    readFileSync(new URL(`../../contracts/oracle/tests/data/${name}.txt`, import.meta.url), "utf8")
      .split("\n")
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => line.split(" "));
  const year = list("benji-year");
  const grown = year.reduce((worth, [, rate]) => worth * (1 + Number(rate) / 100), 1_000_000);
  assert.equal(count(grown - 1_000_000, 0), YEAR);
  assert.ok(words.includes(`<dt>$${YEAR}</dt>`));
  assert.ok(words.includes(`in ${year.length} payments`));
  const stocks = JSON.parse(readFileSync(new URL("./stocks.json", import.meta.url), "utf8"));
  assert.ok(words.includes(`<dt>${(stocks.stocks ?? stocks).length}</dt>`));
  const last = list("fund-dividends").filter(([, date]) => date!.startsWith("2025"));
  const paid = last.reduce((sum, [, , before, , amount]) => sum + (1_000_000 * Number(amount)) / Number(before), 0);
  const funds = new Set(last.map(([fund]) => fund)).size;
  assert.ok(words.includes(`${funds} other funds paid $${count(paid / funds, 0)} in 2025`));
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
});

test("a live day of the large dividend goes through the same steps, and stops at the sale", () => {
  assert.equal(large.came, DAY.shares * DAY.before);
  assert.equal(large.loan, DAY.loan);
  assert.ok(saved(large) > large.paid * DAY.after);
  let live = freshDay("2026-12-28", large);
  const seen = new Set([reachedDay(live)]);
  for (const receipt of large.receipts.filter(({ name }) => !["Liquidator approved", "Sold"].includes(name!))) {
    live = goOn(live, { receipt });
    seen.add(reachedDay(live));
  }
  assert.deepEqual([...seen], [null, "borrow", "fall", "dividend"]);
  assert.equal(viewDay("compare", live).more, "");
  assert.match(viewDay("compare", live).tally("plain").unit, /still up for sale/);
});

test("the receipts of the large dividend are all in its table, once for each side", () => {
  const rows = linesDay(large);
  const shown = rows.flatMap(({ plain, vault }) => [...plain, ...vault].map(({ hash }) => hash));
  for (const { hash } of large.receipts) assert.ok(shown.includes(hash), hash);
  // The fall is one transaction for both.
  assert.equal(shown.length, large.receipts.length + 1);
  assert.deepEqual(rows[3]!.plain.map(({ name }) => name), ["Auction started"]);
  assert.deepEqual(rows[3]!.vault.map(({ name }) => name), ["Refused, no price", "Refused, the loan is healthy"]);
});

test("the night shows its new shares from the dividend on", () => {
  assert.deepEqual(STEPS.night.map((step) => viewNight(step, run).more !== ""), [false, true, true, true]);
  assert.ok(Object.values(NOTE).every((note) => note.endsWith(".")));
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
