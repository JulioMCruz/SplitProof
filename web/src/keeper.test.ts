// What the keeper does at each moment of a split.

import assert from "node:assert/strict";
import { test } from "node:test";
import { duty } from "./keeper.ts";
import { STATUS, type Status } from "./stage.ts";

test("before a split it records the price once, and then waits", () => {
  assert.equal(duty("open", false), "nothing");
  assert.equal(duty("open", true), "mark");
  assert.equal(duty("closing", true), "wait");
});

test("after a split it waits for the new price and reopens", () => {
  for (const status of ["waiting", "no-price", "old-price"] as const) assert.equal(duty(status, false), "wait");
  assert.equal(duty("ready", false), "reopen");
});

test("a price that moved first passes by itself only while the split is ahead", () => {
  for (const status of ["new-price", "ambiguous"] as const) {
    assert.equal(duty(status, true), "wait");
    assert.equal(duty(status, false), "call");
  }
});

test("everything else needs the guardian", () => {
  const rest: Status[] = ["no-mark", "value-moved", "unannounced", "no-count", "stale-count", "missed-report"];
  for (const status of rest) assert.equal(duty(status, false), "call");
  assert.equal(STATUS.length, rest.length + 8);
});
