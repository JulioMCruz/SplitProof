// What the page says has to match what the pools did, and docs/SPLITS.md has to match the page.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import recorded from "./recorded.json" with { type: "json" };
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { commands } from "./pool.ts";
import { real, stepsOf, type Run, type Step } from "./run.ts";
import type { Story } from "./stage.ts";
import { asExpected, ending, said, sentence } from "./words.ts";

const runs = recorded.runs as unknown as Record<Story, Run>;
const file = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** What both pools did at one step, in the words of the page. */
const answers = (run: Run, step: Step) => {
  const now = run.frames.find((frame) => frame.step === step)!;
  return [said("careful", now, run), said("guarded", now, run)];
};

for (const run of Object.values(runs)) {
  test(`${run.story}: every step is there, with a transaction of its own`, () => {
    const steps = run.frames.map((frame) => frame.step);
    assert.deepEqual(steps, [...stepsOf(run.story)]);
    assert.equal(new Set(run.frames.map((frame) => frame.hash)).size, steps.length);
    assert.ok(asExpected(run));
  });

  test(`${run.story}: SplitProof gives the right value or none`, () => {
    for (const now of run.frames) {
      const { value } = now.guarded;
      if (value !== null) assert.ok(Math.abs(value - real(now, run.story).value) < 1, now.step);
    }
  });
}

test("the price first: only one pool liquidates, and only the other one lends again", () => {
  const run = runs["price-first"];
  assert.deepEqual(answers(run, "struck"), ["Liquidation started", "Refused, no price"]);
  assert.deepEqual(answers(run, "lent"), ["Refused, in liquidation", "Lent $500"]);
});

test("the share count first: only one pool lends too much", () => {
  const run = runs["count-first"];
  assert.deepEqual(answers(run, "struck"), ["Lent $20,000", "Refused, no price"]);
  assert.deepEqual(answers(run, "lent"), ["Refused, not enough stock", "Lent $500"]);
});

test("a real crash: the price guard freezes its pool, and SplitProof does not", () => {
  const run = runs.crash;
  assert.deepEqual(answers(run, "struck"), ["Refused, no price", "Liquidation started"]);
  assert.deepEqual(answers(run, "retried"), ["Refused, no price", "Already in liquidation"]);
  assert.ok(run.frames.every(({ guarded }) => guarded.value !== null));
});

test("the end shows what each mistake costs, and SplitProof costs nothing", () => {
  const end = (story: Story) => {
    const run = runs[story];
    const now = run.frames.at(-1)!;
    return [ending("careful", now, run), ending("guarded", now, run)].map(
      ({ amount, unit, wrong }) => `${amount} ${unit}${wrong ? "!" : ""}`,
    );
  };
  assert.deepEqual(end("count-first"), ["$16,807 short!", "$0 short"]);
  assert.deepEqual(end("price-first"), ["$3,193 at risk!", "$0 at risk"]);
  assert.deepEqual(end("crash"), ["$1,900 stuck!", "$0 stuck"]);
});

test("an answer nobody expected is never told as a success", () => {
  const run = structuredClone(runs["price-first"]);
  const struck = run.frames.find((frame) => frame.step === "struck")!;
  struck.outcome!.guarded = "went-through";
  assert.match(sentence(struck, run), /unexpected/);
  assert.equal(asExpected(run), false);
});

test("the page and docs/SPLITS.md give the numbers that compare.rs checks", () => {
  const tests = file("../../contracts/oracle/tests/compare.rs");
  const [html, splits] = [file("../splits.html"), file("../../docs/SPLITS.md")];
  const checked = (pattern: RegExp) => pattern.exec(tests)!.slice(1).join(" ");
  const numbers: Record<string, string> = {
    multiply: `${checked(/\(multiply\.wrong, freeze\.wrong\), \((\d+)/)} 0 0`,
    "pause(0)": checked(/pause\(0\), \((\d+), (\d+), (\d+)\)/),
    "pause(1)": checked(/pause\(1\), \((\d+), (\d+), (\d+)\)/),
    "pause(2)": checked(/pause\(2\), \((\d+), (\d+), (\d+)\)/),
    splitproof: checked(/\(splitproof\.wrong, .*\), \((\d+), (\d+), (\d+)\)/),
  };
  const digits = (cells: string[]) => cells.map((cell) => /\d+/.exec(cell)![0]).join(" ");
  for (const [rule, expected] of Object.entries(numbers)) {
    const row = html.split("\n").find((line) => line.includes(`data-rule="${rule}"`))!;
    assert.equal(digits(row.match(/<td>\d+/g)!), expected);
  }
  const row = (name: string) => splits.split("\n").find((line) => line.startsWith(`| ${name}`))!;
  const cells = (name: string) => digits(row(name).replaceAll("*", "").split("|").slice(2, 5));
  assert.equal(cells("Latest price ×"), numbers.multiply);
  for (const [i, limit] of [10, 20, 30].entries()) {
    assert.equal(cells(`Pause when the value jumps more than ${limit}%`), numbers[`pause(${i})`]);
  }
  assert.equal(cells("**SplitProof** |"), numbers.splitproof);
});

test("docs/SPLITS.md links these runs and the contracts that are live", () => {
  const splits = file("../../docs/SPLITS.md");
  for (const { frames } of Object.values(runs)) {
    for (const { hash } of frames) assert.ok(splits.includes(hash), hash);
  }
  const { pool, oracle, router, feed, stock } = deployment.live;
  for (const id of [pool, oracle, router, feed, stock]) assert.ok(splits.includes(id), id);
});

test("the page, docs/SPLITS.md and the scripts list a stock with the same rules", () => {
  const rules = (text: string) => JSON.parse(/--rules '(\{[^']*\})'/.exec(text)![1]!);
  const shown = rules(commands("", 8, 700));
  assert.deepEqual(shown, rules(file("../../docs/SPLITS.md")));
  assert.deepEqual(shown, rules(file("../../scripts/live.sh")));
});

test("the page states today's value as the contract keeps it", () => {
  assert.match(commands("", 8, 671.9), /"multiplier":"8000000000000000000"/);
  assert.match(commands("", 8, 671.9), /"price":"6719000000"/);
});

test("The deployed policy admits the local auction replay and both subtitle tracks", () => {
  const { headers } = JSON.parse(file("../../vercel.json"));
  const global = headers.find((entry: { source: string }) => entry.source === "/(.*)");
  const policy = global.headers.find((h: { key: string }) => h.key === "Content-Security-Policy");
  assert.match(policy.value, /(?:^|;)\s*media-src 'self'\s*(?:;|$)/);
  const page = file("../auctions.html");
  assert.ok(page.includes('src="./splitproof.mp4"'));
  for (const lang of ["en", "es"]) {
    assert.ok(page.includes(`src="./pitch.${lang}.vtt"`));
    assert.match(file(`../public/pitch.${lang}.vtt`), /^WEBVTT\s+[\s\S]*-->/);
  }
});
