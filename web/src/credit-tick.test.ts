import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {domain,tick} from "./credit-tick.ts";
import {markets} from "./desk-api.ts";
const {exits:[spy,qqq]}=JSON.parse(readFileSync(new URL("../public/desk-snapshot.json",import.meta.url),"utf8"));
test("binds the entire report and the $50 sale in network byte order",async()=>{
  const {fields,bytes}=await tick(spy);
  const prefix=Buffer.from(domain);
  assert.deepEqual(Buffer.from(bytes.slice(0,prefix.length)),prefix);
  assert.equal(fields.length,7);
  for(let i=0;i<7;i++)assert.equal(Buffer.from(bytes).readBigInt64BE(prefix.length+16*i+8),fields[i]);
  assert.equal(fields[6],BigInt(spy.sales[1].out.replace(".","")));
  assert.notDeepEqual(bytes,(await tick({...spy,extra:"changed"})).bytes);
});
test("no proof for a different issuer, ticker, pause or missing route",async()=>{
  for(const other of [qqq,{...spy,id:qqq.id},{...spy,ref:{...spy.ref,halted:true}},
    {...spy,sales:spy.sales.map((s:object,i:number)=>i===1?{...s,state:"no-route",out:null}:s)}])
    await assert.rejects(tick(other));
  for(const q of ["credit=QQQ","credit=SPY&out=999","credit=SPY&credit=SPY"])
    assert.equal((await markets(new Request("https://splitproof.cc/api/markets?"+q))).status,400);
});
