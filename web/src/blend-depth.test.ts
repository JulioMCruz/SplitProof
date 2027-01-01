import sample from "./blend-depth-sample.json" with {type:"json"};
import { test } from "node:test";
import assert from "node:assert/strict";
import { depthTest } from "./blend-depth.ts";
import market from "../public/underwrite.json" with {type:"json"};
const book = market.ticket.file.proposal.book;
test("the dashboard uses exactly the archived observations",()=>{
 const {ledger,snapshotHash}=market.ticket.file.proposal;
 assert.deepEqual(sample,{ledger,snapshotHash,book});
});
const run = (bps:number, amount="100", index=1)=>depthTest(book,book.positions[index].account,amount,bps);
test("fixed price, thinner shared bid changes B's offer without touching the signed record",()=>{
  const original = JSON.stringify(book);
  const {reference,scenario,firstRejectedBps}=run(4500);
  assert.equal(firstRejectedBps,4055);
  assert.equal(reference.proposed,"100.0000000");
  assert.equal(scenario.proposed,"53.4448539");
  assert.equal(scenario.constrainedBy,"SHARED");
  assert.equal(reference.accountRoom,scenario.accountRoom);
  assert.equal(reference.valuation,scenario.valuation);
  assert.equal(JSON.stringify(book),original);
});
test("one basis point boundary, hold and recovery",()=>{
  assert.equal(run(4054).scenario.decision,"WITHIN_SCREEN");
  assert.equal(run(4055).scenario.decision,"LIMIT");
  assert.equal(run(5500).scenario.decision,"HOLD");
  assert.deepEqual(run(0).scenario,run(5500).reference);
  assert.equal(run(4500,"53.4448539").scenario.decision,"WITHIN_SCREEN");
  assert.equal(run(4500,"53.4448540").scenario.decision,"LIMIT");
});
test("A hits the individual ceiling at recorded depth",()=>{
  const a=run(0,"10",0);
  assert.equal(a.firstRejectedBps,0);
  assert.equal(a.scenario.proposed,"8.8885411");
  assert.equal(a.scenario.constrainedBy,"ACCOUNT");
});
test("bad scenarios cannot be quoted",()=>{
  for(const b of [-1,0.1,NaN,9901])assert.throws(()=>run(b));
  for(const n of ["0","-1","1.00000000","2e2",""])assert.throws(()=>run(0,n));
  assert.throws(()=>depthTest(book,"absent","10",0));
});
