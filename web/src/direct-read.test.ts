import {test} from "node:test";
import assert from "node:assert/strict";
import * as S from "@stellar/stellar-sdk";
import {compareSources,checkDirect} from "../../integrations/credit-desk/source.mjs";
import file from "../public/advisory-example.json" with {type:"json"};
import {gridB,replayB} from "./joint-check.ts";
import saved from "../public/direct-source.json" with {type:"json"};
import run from "../public/joint-depth.json" with {type:"json"};
import {readFileSync} from "node:fs";

const copy=()=>structuredClone({...file.snapshot,network:S.Networks.PUBLIC});
test("same ledger requires matching pool entries and both exact oracle reads",async()=>{
  const r=compareSources(S,file,copy());
  assert.equal(r.state,"SAME_LEDGER");
  assert.equal(r.positions,3);
  assert.equal(r.entries,10);
  assert.equal(r.ratio,"0.1061110");
  await assert.rejects(checkDirect(S,file),/Live Fixed/);
});
test("a later reread is separate and changed data fail closed",()=>{
  const d=copy();
  d.ledger++;d.feed.forEach(f=>f.ledger++);
  assert.equal(compareSources(S,file,d).state,"UNCHANGED_REREAD");
  d.entries[1].last++;
  assert.throws(()=>compareSources(S,file,d),/Inconclusive/);
  const earlier=copy();earlier.ledger--;
  assert.throws(()=>compareSources(S,file,earlier),/behind/);
});
test("forged ledger entries, wrong feed, stale observation, substituted network and debt",()=>{
  const d=copy();d.entries[0].raw=d.entries[1].raw;
  assert.throws(()=>compareSources(S,file,d),/Pool mismatch/);
  const f=copy();f.feed[1].raw=f.feed[0].raw;
  assert.throws(()=>compareSources(S,file,f),/Oracle mismatch/);
  const old=copy();old.feed[1].ledger-=8;
  assert.throws(()=>compareSources(S,file,old),/oracle ledger/);
  const net=copy();net.network=S.Networks.TESTNET;
  assert.throws(()=>compareSources(S,file,net),/network/);
  const forged=structuredClone(file);forged.proposal.book.positions[1].debt="0";
  assert.throws(()=>compareSources(S,forged,copy()),/debt/);
  const tampered=structuredClone(file);tampered.proposal.book.xlmPrice="1234";
  assert.throws(()=>compareSources(S,tampered,copy()),/valuation/);
});
test("B replay validates all six results including recovery, rejects altered bundles",()=>{
  const rows=replayB(run);
  assert.deepEqual(rows.map(r=>r.offer),["100.0000000","100.0000000","99.9680473","53.4448539","0.0000000","100.0000000"]);
  const r=structuredClone(run);r.steps[4].preimage=r.steps[3].preimage;
  assert.throws(()=>replayB(r));
  const f=structuredClone(run);f.steps[3].envelope=f.steps[2].envelope;
  assert.throws(()=>replayB(f));
});
test("entire B grid matches including price invariant and rounding",async()=>{
  const csv=readFileSync(new URL("../public/joint-grid.csv",import.meta.url),"utf8");
  assert.equal(await gridB(csv),9901);
  await assert.rejects(gridB(csv.replace("12227661056","12227661055")),/B cut/);
});
test("recorded direct read comes from a second provider and matches the signed ledger",()=>{
  assert.notEqual(saved.file.snapshot.source,saved.observed.source);
  const result=compareSources(S,saved.file,saved.observed);
  assert.equal(result.state,"SAME_LEDGER");
  assert.equal(result.ledger,66296302);
  assert.equal(result.ratio,"0.1065591");
});
test("live RPC adapter builds keys and calls both assets, rejecting an order expired during read",async()=>{
  const direct=saved.observed;
  const origin=Date.now;
  let calls=0;
  const clock=saved.file.proposal.issuedAt*1000;
  Date.now=()=>clock;
  class Mock {
    async getNetwork(){return {passphrase:S.Networks.PUBLIC}}
    async getLedgerEntries(...keys:unknown[]){
      assert.equal(keys.length,10);
      return {latestLedger:direct.ledger,entries:direct.entries.map(v=>({
        key:S.xdr.LedgerKey.fromXDR(v.key,"base64"),val:S.xdr.LedgerEntryData.fromXDR(v.raw,"base64"),
        lastModifiedLedgerSeq:v.last
      }))};
    }
    async simulateTransaction(){
      const value=direct.feed[calls++%2];
      return {latestLedger:direct.ledger,result:{retval:S.xdr.ScVal.fromXDR(value.raw,"base64")}};
    }
  }
  const fake={...S,rpc:{Server:Mock,Api:{isSimulationSuccess:()=>true}}};
  try{
    const r=await checkDirect(fake,saved.file);
    assert.equal(calls,2);assert.equal(r.state,"SAME_LEDGER");
    let reads=0;
    Date.now=()=>reads++===0?clock:saved.file.proposal.expiresAt*1000;
    await assert.rejects(checkDirect(fake,saved.file),/Expired during read/);
  }finally{Date.now=origin}
});
