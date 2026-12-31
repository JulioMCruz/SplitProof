import {test} from "node:test";
import assert from "node:assert/strict";
import {spending} from "./spending.ts";
test("one SPY payment and one post per tick, no inclusion double-count or clearance",()=>{
 const a=spending(4064,10000,[11721,4332],0.11,10,200);
 assert.equal(a.data,4.064);
 assert(Math.abs(a.subtotal-14.7816)<.001);
 assert(a.room>0&&!a.ready);
 assert.equal(a.subtotal,spending(4064,10000,[11721,4332],0.11,10,300).subtotal);
 assert.equal(spending(4064,100000,[11721,104406],0.11,10,200).room<0,true);
 assert.throws(()=>spending(4064,10000,[],0.11,10,200));
 assert.throws(()=>spending(0,10000,[11721,4332],0.11,10,200));
});
