import {test} from "node:test";
import assert from "node:assert/strict";
import {costWindow} from "./cost.ts";
import config from "../../vercel.json" with {type:"json"};
const {crons}=config;
test("30 UTC days include the hourly purchase but never double count minute 23",()=>{
 const w=costWindow(crons,"2026-12-31",10,100,[100000,110000],0.01);
 assert.equal(w.weekdays,22);assert.equal(w.through,"2027-01-29");
 assert.equal(w.scenarios[0].batches,4064);
 assert.equal(w.scenarios[1].batches,2860);
 assert.equal(w.scenarios[0].data,40.64);
 assert(w.scenarios[0].remaining<0);
 assert(Math.abs(w.scenarios[0].postProxy-4.4704)<1e-9);
 assert.throws(()=>costWindow([],"2026-12-31",10,100,[100000],0.01));
 assert.throws(()=>costWindow(crons,"2026-12-31",10,100,[],0.01));
});
