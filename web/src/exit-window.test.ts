import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {exitWindow} from "./exit-window.ts";
import {verifyDay} from "./session.ts";
const saved=(file:string)=>readFileSync(new URL("../public/observations/"+file,import.meta.url),"utf8");
test("fixed SPY lot across 40 windows, both directions and both haircuts",()=>{
 const text=saved("spy.ndjson");
 for(const [delay,loss,gain] of [[15,1,2],[30,2,3],[60,3,3]] as const){
   const r=exitWindow(text,delay);
   assert.deepEqual([r.pairs.length,r.lost.length,r.gained.length,r.accepted5,r.accepted6],[40,loss,gain,123,0]);
 }
 assert.throws(()=>exitWindow(text.split("\n").slice(1).join("\n"),30));
 assert.throws(()=>exitWindow(text.replace("4.6562089","4.9562089"),30));
});
test("signed Dec 31 snapshot establishes the first hour of continuous capture while retaining every missed minute",async()=>{
 const report=JSON.parse(saved("pilot-signed.json"));
 const d=await verifyDay(report);
 const q=d.results.find(m=>m.symbol==="QQQ")!;
 assert.deepEqual([d.planned,d.reads,d.consecutive,d.captured,q.estimated,q.holds,q.errors,q.missing],[144,61,60,60,60,1,0,83]);
 report.rows.pop();
 await assert.rejects(verifyDay(report));
});
