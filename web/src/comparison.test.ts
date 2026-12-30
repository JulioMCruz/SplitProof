import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {comparisons,comparison} from "./comparison.ts";

test("ten tokens in either split order, after alignment and in a genuine crash",()=>{
  const cases=comparisons.map((_,i)=>comparison(i));
  assert.deepEqual(cases.map(r=>r.value),[6041280,89910,719280,226370]);
  assert.deepEqual(cases.map(r=>r.priceGuard),[false,true,true,true]);
  const guide=readFileSync(new URL("../../docs/SPLITS.md",import.meta.url),"utf8");
  for(const c of cases)assert(guide.includes("/testnet/tx/"+c.hash));
});
