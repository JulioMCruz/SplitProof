import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {debtAt,replayDebt} from "./debt-window.ts";

const data=await readFile(new URL("../public/qqq-debt.json",import.meta.url));
test("reconstruct debt when the QQQ multiplier changed, including interest and the liquidation",async()=>{
 const {assets,totals,shares,change}=await replayDebt(data);
 assert.deepEqual(totals,{Borrow:31,Repay:17,Liquidate:1,AccrueInterest:558});
 assert.equal(assets,"292289186766");
 assert.equal(shares,"291480930685201730");
 assert.equal(new Date(change.effective*1000).toISOString(),"2026-12-22T01:15:53.000Z");
 const earlier=debtAt(JSON.parse(data.toString()).events,change.block);
 assert.equal(earlier.assets,"292289074998");
});
test("detect a changed event, duplicate or reordered receipt",async()=>{
 const rows=JSON.parse(data.toString()).events;
 await assert.rejects(replayDebt(data.subarray(1)));
 assert.throws(()=>debtAt([rows[1],rows[1]],143745261));
 assert.throws(()=>debtAt(rows.reverse(),143745261));
});
test("subtract both repayment and bad debt at liquidation and exclude later activity",()=>{
 const event=(kind:string,block:number,args:string[])=>({kind,block,args,index:1,tx:"0x"+"a".repeat(64)});
 const rows=[event("Borrow",1,["70","50"]),event("Liquidate",2,["20","14","400","5","3"]),event("Borrow",3,["10","9"])];
 const d=debtAt(rows,2);
 assert.equal(d.shares,"33");
 assert.equal(d.assets,"45");
 assert.equal(d.count,2);
});
