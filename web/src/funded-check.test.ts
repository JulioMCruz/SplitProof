import {test} from "node:test";
import assert from "node:assert/strict";
import {xdr,scValToNative,nativeToScVal} from "@stellar/stellar-sdk";
import {replayFunded,type FundedRun} from "./funded-check.ts";
import run from "../public/funded-depth.json" with {type:"json"};

test("two funded rounds, four signers and 23 calls",()=>{
 const signers=replayFunded(run);
 assert.equal(signers.length,23);
 assert.equal(new Set(signers).size,4);
});
function reject(name:string,edit:(v:FundedRun)=>void){
 test("reject "+name,()=>{
  const copy=structuredClone(run);
  edit(copy);
  assert.throws(()=>replayFunded(copy));
 });
}
reject("reused transfer",r=>{r.steps[17]=r.steps[14]});
reject("changed borrower",r=>{r.people.first=r.people.second});
reject("wrong pool",r=>{r.desk.pool=r.pricing});
reject("later ledger",r=>{r.steps[22].ledger++});
reject("replaced close",r=>{r.steps[21].preimage=r.steps[19].preimage});
reject("other signed request",r=>{r.steps[16].envelope=r.steps[17].envelope});
reject("recycled capacity",r=>{
 const s=r.steps[17];
 const pre=xdr.InvokeHostFunctionSuccessPreImage.fromXDR(s.preimage,"base64");
 const value=scValToNative(pre.returnValue);
 assert.ok(pre.returnValue.type==="scvMap");
 const map=pre.returnValue.map;
 const entry=map?.find(e=>scValToNative(e.key)==="funded");
 assert.ok(entry);
 Object.assign(entry,{val:nativeToScVal(value.funded+1n,{type:"i128"})});
 s.preimage=pre.toXDR("base64");
});
