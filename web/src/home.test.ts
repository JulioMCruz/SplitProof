// The home page opens on a real run, and says only what that run did.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { crashDay } from "./crash-day.ts";
import { EARLY_STEPS, WORTH, atRisk, cardEarly, earlyAsTold, linesEarly, reachedEarly, sentenceEarly } from "./home-early.ts";
import {
  FELL,
  IBM,
  PAUSE_STEPS,
  cardPause,
  linesPause,
  pauseAsTold,
  reachedPause,
  sentencePause,
  stuck,
} from "./home-pause.ts";
import {
  SPLIT_STEPS,
  TOKENS,
  cardSplit,
  linesSplit,
  missing, opensOn,
  reachedSplit,
  sentenceSplit,
  splitAsTold,
} from "./home-split.ts";
import { asked, decided, toldOf } from "./decisions.ts";
import { asLeft, heldUp, sameLoan, type Left } from "./results.ts";
import recorded from "./fund-recorded.json" with { type: "json" };
import { CASES, DAY, LENT, LOAN, SALE, WAYS, type Case, type Receipt } from "./fund.ts";
import {
  ANSWERS,
  DOING,
  LOANS,
  NOTE,
  NEXT,
  RESULTS,
  ROWS,
  SHARE,
  STEPS,
  STORIES,
  WITHOUT,
  YEAR,
  START,
  YOURS,
  card,
  cardNight,
  checkWords,
  checked,
  count,
  fresh,
  freshDay,
  goOn,
  kept,
  land,
  lines,
  linesDay,
  loanFor,
  loanStep,
  POOL_FAILED,
  TODAY_FAILED,
  holdWords,
  mainnetWords,
  more,
  named,
  nightWords,
  over,
  reached,
  reachedDay,
  saved,
  sentence,
  sentenceDay,
  sizeWords,
  stateOf,
  stateWords,
  statesWords,
  todayFrom,
  tokenWords,
  type Fall,
  type FallStory,
  type Run,
  type Size,
} from "./home-words.ts";
import sizes from "./loan-sizes.json" with { type: "json" };
import { lends } from "./pool.ts";
import splits from "./recorded.json" with { type: "json" };
import type { Run as SplitRun } from "./run.ts";
import { AFTER, BEFORE, CRASH, type Pool } from "./stage.ts";
import { ending, said } from "./words.ts";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const words = html.replace(/\s+/g, " ");
const run = recorded as unknown as Run;
const { dividend, crash } = recorded.whole as unknown as Record<FallStory, Fall>;
const cases = recorded.cases as Record<Case, Receipt[]>;

test("the page opens on a run recorded on testnet, with a receipt in every cell", () => {
  const cells = [
    ...ROWS.flatMap((row) => [run.receipts[row]?.plain, run.receipts[row]?.vault]),
    ...CASES.map((one) => cases[one]),
    ...[dividend, crash].flatMap((day) => WAYS.map((way) => named(day.receipts, way))),
  ];
  for (const cell of cells) {
    assert.ok(cell?.length);
    for (const { hash } of cell) assert.match(hash, /^[0-9a-f]{64}$/);
  }
});

test("the page shows the same numbers before its code runs", () => {
  const { frames } = splits.runs["count-first"] as SplitRun;
  for (const side of ["plain", "vault"] as const) {
    const { number, unit, why } = cardSplit(side, "ask", frames);
    const mine = html.split(`class="loan" id="${side}"`)[1]!.split("</article>")[0]!;
    for (const [field, text] of Object.entries({ number, unit, why })) assert.ok(mine.includes(`data-field="${field}">${text}<`), text);
  }
  assert.ok(html.includes(`data-name="${WITHOUT.split}"`) && html.includes(`<h2>${WITHOUT.split}</h2>`));
  assert.ok(html.includes(`>${opensOn(frames)}</p>`) && html.includes(`<span id="go-text">${START.split}</span>`));
  assert.equal(html.split(`testnet/tx/${frames.find(({ step }) => step === "struck")!.hash}">See the transaction<`).length, 3);
});

test("the page gives the loan, the fall and the approval of the real runs", () => {
  const loan = `$${LOAN.toLocaleString("en-US")}`;
  for (const text of [words, DOING.borrow!, sentence("borrow", run)]) assert.ok(text.includes(loan));
  assert.ok(words.includes(`The days when the fund falls lend $${DAY.loan.toLocaleString("en-US")}`));
  const fall = `${(100 * (1 - DAY.after / DAY.before)).toFixed(2)}%`;
  assert.equal(words.split(`−${fall}`).length - 1, CASES.length);
  assert.ok(words.includes(`fell ${fall} in a day`) || words.includes(`fell ${fall} in one day`));
  // What the page says without the code that talks to Stellar is what that code uses.
  const { shares, before, after, paid, loan: large } = DAY;
  assert.deepEqual(LOANS, { shares, came: shares * before, loan: large, lent: LENT.day });
  assert.deepEqual(SHARE, { before, after, paid, extra: Math.round((100 * shares * paid) / after) / 100 });
  for (const price of [before, after]) assert.ok(YOURS.dividend!.say.includes(`$${price}`));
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

test("only SplitProof keeps the loan of a day with a dividend, and all three sell in a crash", () => {
  const { plain, solo, vault } = dividend.ways;
  assert.ok(plain.ends! < solo.ends! && solo.ends! < vault.ends!);
  // With SplitProof, the borrower has the value of the day before, but for the interest of the loan.
  assert.ok(Math.abs(vault.ends! - LOANS.came) < 5);
  assert.equal(vault.sale, undefined);
  for (const way of WAYS) assert.ok(crash.ways[way].back! >= LENT.day, way);
  for (const [story, day] of [["dividend", dividend], ["crash", crash]] as const) {
    for (const way of WAYS) {
      const { answers, sale } = day.ways[way];
      assert.deepEqual(answers, ANSWERS[story][way], `${story}, ${way}`);
      if (sale !== undefined) assert.ok(sale > (LOANS.shares * SALE.part) / 100 - 25 && sale < LOANS.shares, `${sale}`);
    }
  }
});

test("a live run says that its sale goes on, and how the recorded one ended", () => {
  const { ends, ...open } = dividend.ways.plain;
  const live: Fall = { ...dividend, ways: { ...dividend.ways, plain: open } };
  const selling = card("plain", "compare", "dividend", live, { offer: { ledger: 9, of: 189 }, recorded: dividend });
  assert.deepEqual([selling.number, selling.unit, selling.final], ["Still selling", "its sale ends in about 15 min", false]);
  const waiting = card("plain", "compare", "dividend", live, { recorded: dividend });
  assert.equal(waiting.number, "For sale");
  assert.ok(waiting.why.endsWith(`$${count(ends!)}`) && /recorded/.test(waiting.why));
  assert.equal(more("compare", live), "");
  assert.match(sentenceDay("dividend", "compare", live), /still selling/);
  // A live run that is over has its own balance, some cents away from the recorded one.
  const mine: Fall = { ...dividend, ways: { ...dividend.ways, vault: { ...dividend.ways.vault, ends: 11_992.17 } } };
  const over = card("vault", "compare", "dividend", mine, { recorded: dividend });
  assert.deepEqual([over.number, over.final], ["$11,992.17", true]);
  assert.ok(over.why.endsWith(`$${count(dividend.ways.vault.ends!)}`) && /recorded/.test(over.why));
  // Blend's sale can be over while the one of the vault alone goes on.
  const { ends: _, ...unsold } = dividend.ways.solo;
  assert.match(sentenceDay("dividend", "compare", { ...dividend, ways: { ...dividend.ways, solo: unsold } }), /more than Blend alone/);
});

test("what the vault saves and what the right price saves add up", () => {
  const [all, vault, price] = [saved(dividend), saved(dividend, "solo"), saved(dividend, "vault", "solo")];
  assert.equal(Math.round(100 * (vault + price)), Math.round(100 * all));
  const words = sentenceDay("dividend", "compare", dividend);
  const form = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
  for (const one of [all, vault, price]) assert.ok(words.includes(`$${count(one)}`) && form.includes(`$${count(one)}`), `${one}`);
});

test("docs/RECEIPTS.md links the same runs", () => {
  const receipts = readFileSync(new URL("../../docs/RECEIPTS.md", import.meta.url), "utf8");
  const hashes = ROWS.flatMap((row) => Object.values(run.receipts[row]!).flat());
  hashes.push(...Object.values(cases).flat(), ...dividend.receipts, ...crash.receipts);
  for (const { hash } of hashes) assert.ok(receipts.includes(hash), hash);
});

test("each day has one receipt for every time somebody tried to liquidate", () => {
  const tries = (one: Case, side: "plain" | "vault") =>
    named(cases[one]!, side, ANSWERS[one][side]).flatMap(({ name }) => (/^(Auction|Refused|Liq)/.test(name!) ? name : []));
  assert.deepEqual(tries("dividend", "plain"), ["Auction started"]);
  assert.deepEqual(tries("dividend", "vault"), ["Refused, no price", "Refused, the loan is healthy"]);
  assert.deepEqual(tries("crash", "vault"), ["Auction started"]);
  assert.deepEqual(tries("mismatch", "vault"), ["Refused, no price", "Refused, no price"]);
  // The runs that go on until everybody is home say who bought, too.
  for (const way of WAYS) {
    const names = named(crash.receipts, way, crash.ways[way].answers).map(({ name }) => name);
    assert.ok(names.indexOf("Auction started") < names.indexOf("Sold"), way);
  }
  // That day has no loan in Blend alone.
  assert.equal(named(cases.mismatch, "plain").length, 0);
});

test("the four cases give the numbers of the recorded runs", () => {
  const cell = (one: string, side: string) =>
    new RegExp(`data-case="${one}".*?data-side="${side}">(.*?)</td>`).exec(words)![1];
  for (const way of ["plain", "vault"] as const) {
    assert.ok(words.includes(`gets back $${count(crash.ways[way].back!)} of $${LENT.day.toLocaleString("en-US")}`));
  }

  const split = splits.runs["count-first"] as SplitRun;
  const short = (pool: Pool) => ending(pool, split.frames.at(-1)!, split);
  assert.ok(cell("split", WITHOUT.split)!.includes(`${short("careful").amount} ${short("careful").unit}`));
  assert.ok(cell("split", "With SplitProof")!.includes(`${short("guarded").amount} ${short("guarded").unit}`));
  assert.ok(words.includes(`−${(100 * (1 - AFTER.price / BEFORE.price)).toFixed(2)}%`));
  for (const [side, pool] of [["plain", "careful"], ["vault", "guarded"]] as const) {
    const names = linesSplit(split.frames).flatMap((line) => line[side].map(({ hash, name }) => [hash, name]));
    for (const frame of split.frames.filter(({ outcome }) => outcome)) {
      const [, name] = names.find(([hash]) => hash === frame.hash)!;
      assert.equal(name, said(pool, frame, split));
    }
  }
});

test("a split goes through its steps, and only the pool that multiplies ends short", () => {
  const { frames } = splits.runs["count-first"] as SplitRun;
  assert.ok(splitAsTold(frames));
  assert.deepEqual([...new Set(frames.map((_, at) => reachedSplit(frames.slice(0, at + 1))))], [null, ...SPLIT_STEPS]);
  assert.deepEqual([Math.round(missing("plain", frames)), missing("vault", frames)], [16_807, 0]);
  const at = (side: "plain" | "vault") => SPLIT_STEPS.map((step) => cardSplit(side, step, frames).number);
  assert.deepEqual(at("plain"), ["$7,552", "$60,413", "Lent $20,000", "$24,000", "$16,807"]);
  assert.deepEqual(at("vault"), ["$7,552", "No price", "Refused", "Open again", "$0"]);
  assert.match(sentenceSplit("compare", frames), /multiplies ends \$16,807 short/);
  // What the page says without the code that talks to Stellar is what that code uses.
  assert.deepEqual([TOKENS.before, TOKENS.after, TOKENS.shares], [BEFORE.price, AFTER.price, AFTER.shares]);
  assert.ok(html.includes(`fell from $${BEFORE.price} to $${AFTER.price}`));
  // Every transaction of the run is in its table.
  const shown = new Set(linesSplit(frames).flatMap(({ plain, vault }) => [...plain, ...vault].map(({ hash }) => hash)));
  assert.deepEqual([...shown].sort(), frames.map(({ hash }) => hash).sort());
  // And one test leads to the next.
  assert.deepEqual([NEXT.split?.story, NEXT.pause?.story, NEXT.dividend], ["pause", "dividend", undefined]);
});

test("when the price of a share changes first, only the pool that multiplies sells a healthy loan", () => {
  const run = splits.runs["price-first"] as SplitRun;
  const { frames } = run;
  assert.ok(earlyAsTold(frames));
  assert.deepEqual([...new Set(frames.map((_, at) => reachedEarly(frames.slice(0, at + 1))))], [null, ...EARLY_STEPS]);
  const at = (side: "plain" | "vault") => EARLY_STEPS.map((step) => cardEarly(side, step, frames).number);
  assert.deepEqual(at("plain"), ["$7,552", "$899", "For sale", "Still for sale", "$3,193"]);
  assert.deepEqual(at("vault"), ["$7,552", "No price", "Refused", "Open again", "$0"]);
  assert.match(sentenceEarly("compare", frames), /with \$3,193 of the borrower's/);
  // The numbers are those that the pools gave, and those of the other page.
  const saw = frames.find(({ step }) => step === "changed")!;
  assert.deepEqual([saw.careful.value!.toFixed(2), saw.guarded.value], [WORTH.seen.toFixed(2), null]);
  const { amount } = ending("careful", frames.at(-1)!, run);
  assert.equal(amount, `$${count(atRisk("plain", frames), 0)}`);
  assert.equal(atRisk("vault", frames), 0);
  assert.ok(words.includes("$7,193 of stock looks like $899. A healthy loan goes up for sale."));
  // Every transaction of the run is in its table, and each answer is what the pool said.
  const table = linesEarly(frames);
  const shown = new Set(table.flatMap(({ plain, vault }) => [...plain, ...vault].map(({ hash }) => hash)));
  assert.deepEqual([...shown].sort(), frames.map(({ hash }) => hash).sort());
  const expected = {
    "no-price": /no price/,
    "went-through": /Auction started|Lent/,
    "in-liquidation": /[Ff]or sale/,
    "healthy-loan": /healthy/,
  };
  for (const [side, pool] of [["plain", "careful"], ["vault", "guarded"]] as const) {
    for (const { hash, outcome } of frames.filter((one) => one.outcome)) {
      const cell = table.flatMap((line) => line[side]).find((one) => one.hash === hash)!;
      assert.match(cell.name!, expected[outcome![pool] as keyof typeof expected]);
    }
  }
});

test("the shares that a pool sees, times their price, are the dollars it sees", () => {
  const dollarsSeen = (why: string, price: number) => {
    const [, shares, dollars] = why.match(/(\d+) shares at the (?:old|new) price, \$([\d,]+)/) ?? [];
    assert.equal(Math.round(Number(shares) * price), Number(dollars?.replaceAll(",", "")), why);
  };
  const runs = splits.runs as unknown as Record<"count-first" | "price-first", SplitRun>;
  for (const step of SPLIT_STEPS.slice(1)) dollarsSeen(cardSplit("plain", step, runs["count-first"].frames).why, TOKENS.before);
  for (const step of EARLY_STEPS.slice(1)) dollarsSeen(cardEarly("plain", step, runs["price-first"].frames).why, TOKENS.after);
  dollarsSeen(html.match(/data-field="why">([^<]+)</)?.[1] ?? "", TOKENS.before);
});

test("a stock that really falls 22% freezes the pool with a pause, and not the one with SplitProof", () => {
  const run = splits.runs.crash as SplitRun;
  const { frames } = run;
  assert.ok(pauseAsTold(frames));
  assert.deepEqual([...new Set(frames.map((_, at) => reachedPause(frames.slice(0, at + 1))))], [...PAUSE_STEPS]);
  assert.deepEqual([Math.round(stuck("plain", frames)), stuck("vault", frames)], [IBM.loan, 0]);
  const at = (side: "plain" | "vault") => PAUSE_STEPS.map((step) => cardPause(side, step, frames).number);
  assert.deepEqual(at("plain"), ["$2,902", "No price", "Refused", "No price", "$1,900"]);
  assert.deepEqual(at("vault"), ["$2,902", "$226.37", "For sale", "For sale", "$0"]);
  assert.match(sentencePause("compare", frames), /leaves \$1,900 stuck/);
  // The numbers of the page are those of the contract that plays the day.
  assert.deepEqual([IBM.before, IBM.open, IBM.low], [CRASH.before, CRASH.open, CRASH.low]);
  assert.ok(html.includes(`fell from $${IBM.before} to $${IBM.open}`));
  assert.ok(words.includes(`−${(100 * (1 - IBM.open / IBM.before)).toFixed(2)}%`) && words.includes(`really falls ${FELL}%`));
  for (const [side, pool] of [["plain", "careful"], ["vault", "guarded"]] as const) {
    const names = linesPause(frames).flatMap((line) => line[side].map(({ hash, name }) => [hash, name]));
    assert.deepEqual(names.map(([hash]) => hash), frames.map(({ hash }) => hash));
    const said = frames.map(({ outcome }) => outcome?.[pool]);
    const expected = { "no-price": "Refused, no price", "went-through": "Auction started", "in-liquidation": "Already for sale" };
    for (const [index, answer] of said.entries()) {
      if (answer) assert.equal(names[index]![1], expected[answer as keyof typeof expected]);
    }
  }
});

test("a loan is stuck only while its pool has no price and no sale has begun", () => {
  const loan = { collateral: 10, debt: 1_900 };
  assert.equal(heldUp({ ...loan, price: null, inLiquidation: false }), 1_900);
  assert.equal(heldUp({ ...loan, price: 226.37, inLiquidation: false }), 0);
  // A day after the recorded run its price is too old, and the sale goes on.
  assert.equal(heldUp({ ...loan, price: null, inLiquidation: true }), 0);
});

test("a loan that is still open matches only with what the run left, and no more than its interest", () => {
  assert.ok(sameLoan(24_000, 24_000, 0) && sameLoan(24_003.71, 24_000, 1.6));
  // Another loan, a smaller one, or more than 10% a year.
  assert.ok(!sameLoan(24_500, 24_000, 1.6) && !sameLoan(23_999, 24_000, 1.6) && !sameLoan(24_020, 24_000, 1.6));

  const { frames } = splits.runs["count-first"] as SplitRun;
  const since = Date.parse(splits.date);
  const left: Left = { by: "", since, frames };
  const loan = (debt: number, more = {}) => ({ price: null, collateral: 10, debt, inLiquidation: false, ...more });
  const now = (careful: object, guarded: object) =>
    ({ now: since / 1_000 + 86_400, sharesPerToken: 8, sharePrice: 89.91, careful, guarded }) as Parameters<typeof asLeft>[2];
  const same = now(loan(24_003.7), loan(4_500.1));
  assert.deepEqual(asLeft("split", "plain", same, left), { right: true, found: "$16,810.90" });
  assert.deepEqual(asLeft("split", "vault", same, left), { right: true, found: "$0.00" });
  // More was lent, a token left, or the pool with SplitProof lent on stock that is not there.
  assert.equal(asLeft("split", "plain", now(loan(30_000), loan(4_500)), left).right, false);
  assert.equal(asLeft("split", "plain", now(loan(24_003.7, { collateral: 9 }), loan(4_500)), left).right, false);
  assert.equal(asLeft("split", "vault", now(loan(24_003.7), loan(24_500)), left).right, false);

  const early: Left = { ...left, frames: (splits.runs["price-first"] as SplitRun).frames };
  const sold = now(loan(4_000.1, { inLiquidation: true }), loan(4_500.1));
  assert.deepEqual(asLeft("early", "plain", sold, early), { right: true, found: "For sale" });
  assert.deepEqual(asLeft("early", "vault", sold, early), { right: true, found: "Not for sale" });
  assert.equal(asLeft("early", "vault", now(loan(4_000.1), loan(4_500.1, { inLiquidation: true })), early).right, false);

  // After a real fall, the pool with SplitProof matches only while its loan is for sale, with a price or without one.
  const fall: Left = { ...left, frames: splits.runs.crash.frames as Left["frames"] };
  const { sharesPerToken, sharePrice } = fall.frames.at(-1)!;
  const fallen = (careful: object, guarded: object) => ({ ...now(careful, guarded), sharesPerToken, sharePrice });
  const stuck = loan(1_900.03);
  assert.deepEqual(asLeft("pause", "plain", fallen(stuck, stuck), fall), { right: true, found: "$1,900.03" });
  assert.deepEqual(asLeft("pause", "vault", fallen(stuck, { ...stuck, inLiquidation: true }), fall), { right: true, found: "$0.00" });
  assert.equal(asLeft("pause", "vault", fallen(stuck, { ...stuck, price: 226.37 }), fall).right, false);
});

test("what each pool answered comes from Stellar's history, and another answer does not match", () => {
  // What Stellar's history has for two transactions: a request for $20,000 more, and one for $500.
  const receipts = {
    asks: "AAAAAAAAURQAAAAAAAAAAQAAAAAAAAAYAAAAAGZyeNo2ksQ9qlkGnRiWxmsbtus46j70ybyxhz/NCeGOAAAAAA==",
    again: "AAAAAAAAUs8AAAAAAAAAAQAAAAAAAAAYAAAAAJJXRxGnBAhy7wsYKwovdb2auoNqn+RIJ6jaSifEVOqhAAAAAA==",
  };
  const hashOf = (step: string) => asked.find((one) => one.story === "count-first" && one.step === step)!.hash;
  const [struck, lent] = [hashOf("struck"), hashOf("lent")];
  const right = (found: string) => ({ right: true, found });
  assert.deepEqual(toldOf("asks", decided(struck, receipts.asks)), { plain: right("Lent $20,000"), vault: right("Refused, no price") });
  assert.deepEqual(toldOf("again", decided(lent, receipts.again)), { plain: right("Refused, not enough stock"), vault: right("Lent $500") });
  // The receipt of another transaction, and a pool that answered something else.
  assert.equal(toldOf("asks", decided(struck, receipts.again)).vault.right, false);
  assert.equal(toldOf("asks", { kept: true, outcome: { careful: "went-through", guarded: "went-through" } }).vault.right, false);
  assert.throws(() => decided("0".repeat(64), receipts.asks));
});

test("what the main network says is on the page as it was, and then as it is", () => {
  const found = { open: 47, held: 47, balances: 50, stock: true, fund: false, sameCode: true, ledger: 66_256_978 };
  const { say, ...cells } = mainnetWords(found, 47);
  for (const [name, text] of Object.entries(cells)) assert.ok(html.includes(`data-main="${name}">${text}<`), name);
  assert.equal(say, "Read from Stellar's main network just now, at ledger 66,256,978. Blend's pool runs the same code as the pools of this page.");
  assert.equal(mainnetWords({ ...found, open: 46, stock: false }, 47).open, "46 of 47");
  assert.equal(mainnetWords({ ...found, stock: false }, 47).stock, "No");
});

test("the results that the page reads again are the ones it gives", () => {
  const given = [...words.matchAll(/data-result="([^"]+)">(.+?) <small>/g)].map(([, one, text]) => [one, text]);
  assert.deepEqual(given, Object.entries(RESULTS));
  assert.ok(words.includes(`${given.length} results to compare`));
  for (const way of WAYS) assert.equal(RESULTS[`ends-${way}`], `$${count(dividend.ways[way].ends!)}`);
  assert.ok(words.includes(`Check all ${given.length} results`));
  for (const way of ["plain", "vault"] as const) {
    assert.equal(RESULTS[`crash-${way}`], `$${count(crash.ways[way].back!)}`);
  }
  assert.equal(RESULTS["night-plain"], count(run.returned.plain));
  assert.equal(RESULTS["night-vault"], count(run.returned.vault));
  assert.equal(RESULTS["fund-plain"], count(kept(run)));
});

test("a token is worth its shares, and around a split there is no price", () => {
  assert.deepEqual(tokenWords(8, 699.48), ["$87.44", "8", "$699.48"]);
  assert.deepEqual(tokenWords(1.003984, 741.4549), ["$738.51", "1.003984", "$741.45"]);
  assert.deepEqual(tokenWords(8, null), ["Waiting", "8", "No price for now"]);
  assert.deepEqual([loanFor(200, 70), loanFor(null, 70)], ["$140.00", "None for now"]);
  const stocks = JSON.parse(readFileSync(new URL("./stocks.json", import.meta.url), "utf8"));
  const shown = [...html.matchAll(/data-stock="(\w+)">\s*<th scope="row">\w+ <span>(.+?)<\/span>/g)];
  assert.ok(shown.length >= 8);
  for (const [, symbol, name] of shown) {
    const stock = stocks.find((one: { symbol: string }) => one.symbol === symbol);
    assert.equal(stock.name, name!.replace("&amp;", "&"));
  }
  assert.ok(html.includes(`Show all ${stocks.length}<`));
});

test("each token says whether it has a price right now", () => {
  assert.deepEqual([stateOf(0, "open"), stateOf(null, "unlisted")], ["ready", "unlisted"]);
  assert.deepEqual((["open", "no-price", "stale-count", "closing", "old-price", "unannounced", "value-moved"] as const).map((one) => stateOf(null, one)), [
    "price", "price", "price", "split", "split", "guardian", "guardian",
  ]);
  assert.equal(stateWords("ready", 0, 45 * 60_000), "Priced 45 minutes ago");
  const states = [...Array(40).fill("ready"), ...Array(5).fill("price"), ...Array(2).fill("unlisted")];
  assert.equal(statesWords(states), "40 of 47 have a price now, 5 wait for a price, 2 not listed yet");
  assert.equal(statesWords(["ready", "guardian"]), "1 of 2 have a price now, 1 needs the guardian");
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

test("the table says who can hold each token, and from when its numbers are", () => {
  const table = /<table class="tokens"[^]*?<\/table>/.exec(html)![0];
  const rows = table.match(/<tr data-stock=/g)!.length;
  assert.equal(table.split(`<td data-side="A pool can hold it">${holdWords(true)}</td>`).length - 1, rows);
  assert.ok(table.includes('<th scope="col">A pool can hold it</th>'));
  assert.equal(holdWords(false), "With approval");
  // What the page opens with has a date, and the words for a testnet that does not answer give the same one.
  const [, opened] = /id="today-from" role="status">Read from Stellar testnet on ([^.]+)\./.exec(html)!;
  assert.ok(TODAY_FAILED.includes(opened!) && POOL_FAILED.includes(opened!));
  assert.ok(html.includes(`id="pool-from" role="status">At the price of ${opened}.`));
  // The command that looks after a new pool is the one `make pool` prints.
  const script = readFileSync(new URL("../../scripts/new-pool.sh", import.meta.url), "utf8");
  assert.ok(script.includes('echo "   npm run --prefix web keep -- $oracle"'));
  assert.ok(html.includes("<code>npm run --prefix web keep -- ORACLE</code>"));
});

test("the page opens on one of the sizes that the test in Rust measured", () => {
  const chosen = (name: string) => Number(new RegExp(`name="${name}" value="(\\d+)"[^>]* checked`).exec(html)![1]);
  const all = sizes as Size[];
  const size = all.find(({ loan, fall }) => loan === chosen("size") && fall === chosen("fall"))!;
  const { alone, guarded, say } = sizeWords(size);
  assert.ok(html.includes(`id="size-alone">${alone}<`) && html.includes(`id="size-with">${guarded}<`) && words.includes(`>${say}<`));
  assert.ok(html.includes(`id="size-head">A loan of ${size.loan}%<`));
  // Every pair of buttons has its size.
  const values = (name: string) => [...html.matchAll(new RegExp(`name="${name}" value="(\\d+)"`, "g"))].map(([, one]) => Number(one));
  for (const loan of values("size")) for (const fall of values("fall")) assert.ok(all.some((one) => one.loan === loan && one.fall === fall));
  // The one that the page calls covered.
  const [, loan, fall] = /A loan of (\d+)% covers a real fall of (\d+)%/.exec(words)!;
  const covered = all.find((one) => one.loan === Number(loan) && one.fall === Number(fall))!;
  assert.deepEqual([covered.alone, covered.with, covered.never], [0, 0, 0]);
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
  assert.equal(checked([yes, yes]), "All 2 match what Stellar has right now. The loans that are still open grow with their interest.");
  assert.equal(checked([yes, no]), "1 of 2 match. The others changed since the run was recorded.");
  assert.equal(checked([yes, null]), "1 of 2 match. Stellar did not answer for 1.");
});

test("a final number says whether its account still has it", () => {
  assert.match(checkWords(undefined), /^Reading/);
  assert.match(checkWords(null), /did not answer/);
  assert.equal(checkWords({ right: true, found: "$1.00" }), "✓ On Stellar right now");
  assert.equal(checkWords({ right: false, found: "$2.00" }), "✗ On Stellar now: $2.00");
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

test("a live day goes through its steps, and ends for the visitor before Blend's sales do", () => {
  // Without the sale: it goes on after the visitor's part is over.
  const LATER = /^(Liquidator|Sold$|Lender$)/;
  const play = (story: FallStory, day: Fall, home: (receipt: Receipt) => boolean) => {
    const said = Object.fromEntries(WAYS.map((way) => [way, [...day.ways[way].answers]]));
    let live = freshDay("2026-12-29");
    const seen = new Set([reachedDay(live)]);
    for (const receipt of day.receipts.filter((one) => !LATER.test(one.name!) && home(one))) {
      const way = receipt.side ?? "vault";
      const answer = receipt.name === "Liquidation" ? said[way]!.shift() : undefined;
      const last = receipt.name === "Withdraw" && way === "vault";
      live = goOn(live, { receipt, ...(answer && { answer }), ...(last && { ends: day.ways.vault.ends! }) });
      seen.add(reachedDay(live));
    }
    assert.ok(over(story, live), story);
    return [...seen];
  };
  assert.deepEqual(play("dividend", dividend, () => true), [null, "borrow", "fall", "sell", "dividend"]);
  const HOME = /^(Pay back|Withdraw)$/;
  assert.deepEqual(play("crash", crash, ({ name }) => !HOME.test(name!)), [null, "borrow", "fall", "sell"]);
  assert.ok(saved(dividend) > SHARE.extra * SHARE.after);
});

test("a whole day of a dividend is over when all three are home", () => {
  const { ends, ...open } = dividend.ways.solo;
  const early: Fall = { ...dividend, ways: { ...dividend.ways, solo: open } };
  assert.ok(ends && over("dividend", early) && !over("dividend", early, true) && over("dividend", dividend, true));
  // Its sales end before the dividend comes, and the table says so.
  const titles = linesDay(dividend).map(({ title }) => title);
  assert.ok(titles.indexOf("A liquidator buys") < titles.indexOf("Dividend"));
  // While a sale goes on, the page says how much longer.
  const selling: Fall = { ...open && dividend, receipts: dividend.receipts.filter(({ name }) => name !== "Sold") };
  const now = card("solo", "sell", "dividend", selling, { offer: { ledger: 9, of: 189 }, recorded: dividend });
  assert.deepEqual([now.number, now.unit], ["Still selling", "its sale ends in about 15 min"]);
});

test("the receipts of a day with a fall are all in its table", () => {
  for (const day of [dividend, crash]) {
    const rows = linesDay(day);
    const shown = new Set(rows.flatMap(({ plain, solo, vault }) => [...plain, ...solo, ...vault].map(({ hash }) => hash)));
    for (const { hash, name } of day.receipts) assert.ok(shown.has(hash), name);
    // The fall is one transaction for all three.
    const { plain, solo, vault } = rows.find(({ title }) => title === "Fall")!;
    assert.equal(new Set([plain, solo, vault].flat().map(({ hash }) => hash)).size, 1);
  }
  const [tries] = linesDay(dividend).filter(({ title }) => /tries to sell/.test(title));
  assert.deepEqual(tries!.plain.map(({ name }) => name), ["Auction started"]);
  assert.deepEqual(tries!.solo.map(({ name }) => name), ["Auction started"]);
  assert.deepEqual(tries!.vault.map(({ name }) => name), ["Refused, no price", "Refused, the loan is healthy"]);
  assert.equal(lines(run).length, ROWS.length);
});

test("the night shows its new shares from the dividend on", () => {
  assert.deepEqual(STEPS.night.map((step) => more(step, run) !== ""), [false, true, true, true]);
  assert.deepEqual(STEPS.night.map((step) => cardNight("vault", step, run).final), [false, false, false, true]);
  for (const story of STORIES) assert.ok(NOTE[story].endsWith("."));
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
