import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {compareGrid} from "./parity.ts";
import sample from "./blend-depth-sample.json" with {type:"json"};
const csv=readFileSync(new URL("../public/parity.csv",import.meta.url),"utf8");
test("the SDK matches each of four WASM amounts across the whole basis point grid",()=>{
  assert.equal(compareGrid(sample.book,csv),10001);
});
test("one integer unit, missing rows and swapped shocks fail the comparison",()=>{
  assert.throws(()=>compareGrid(sample.book,csv.replace("88885411","88885410")),/Mismatch/);
  assert.throws(()=>compareGrid(sample.book,csv.trim().split("\n").slice(0,-1).join("\n")),/Incomplete/);
  assert.throws(()=>compareGrid(sample.book,csv.replace("\n3801,","\n3800,")),/invalid shock/);
});
