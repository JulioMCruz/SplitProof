import {test} from "node:test";
import assert from "node:assert/strict";
import {SplitProof,signAdvisory,verifyAdvisory,firstScreen} from "../dist/index.js";
import file from "../../web/public/advisory-example.json" with {type:"json"};
import issuer from "../src/report-key.json" with {type:"json"};
const order={intent:{...SplitProof.exampleIntent(1),amount:"100",reference:"73aec134bc1c4c3ab32eb1602d4f9468"},cutBps:4500};
const key=()=>crypto.subtle.generateKey("Ed25519",false,["sign","verify"]);
const pub=async k=>Buffer.from(await crypto.subtle.exportKey("spki",k.publicKey)).toString("base64");
const reviewer=await key(), spki=await pub(reviewer);
const receipt=await signAdvisory(file,order,reviewer.privateKey);
test("desk signs only its assumptions against the original issuer record",async()=>{
  for(const [cutBps,action,amount] of [[0,"ACCEPT","100.0000000"],[4500,"REDUCE","53.4448539"],[5500,"PAUSE","0.0000000"]]){
    const o={...order,cutBps};
    const r=await signAdvisory(file,o,reviewer.privateKey);
    const d=await verifyAdvisory(r,o,spki);
    assert.equal(d.action,action);assert.equal(d.amount,amount);
    assert.equal(d.advisoryOnly,true);assert.equal(d.poolCalled,false);
    assert.equal(d.mode,"example");
  }
});
test("pin both identities and refuse swapped or untrusted keys",async()=>{
  await assert.rejects(verifyAdvisory(receipt,order,issuer.spki),/Issuer/);
  await assert.rejects(verifyAdvisory(receipt,order,await pub(await key())),/signature/);
  const exported=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]);
  await assert.rejects(signAdvisory(file,order,exported.privateKey),/non-exportable/);
});
test("amount, receipt flags, issuer inputs, mode, policy and order ID are bound",async()=>{
  for(const change of [r=>r.decision.amount="100",r=>r.decision.poolCalled=true,r=>r.decision.advisoryOnly=false,
      r=>r.file.proposal.book.together="100",r=>r.file.snapshot.ledger++,r=>r.decision.reviewedAt++]) {
    const r=structuredClone(receipt);change(r);await assert.rejects(verifyAdvisory(r,order,spki));
  }
  for(const patch of [{amount:"1"},{mode:"live"},{reference:"1".repeat(32)},{shockBps:50},{reference:""}])
    await assert.rejects(verifyAdvisory(receipt,{...order,intent:{...order.intent,...patch}},spki));
  await assert.rejects(verifyAdvisory(receipt,{...order,cutBps:4501},spki));
});
test("preview preserves debt, floor and clamp behavior",()=>{
  const b=file.proposal.book;
  assert.equal(firstScreen(b,3800,41868543n).ceiling,19823040n);
  assert.equal(firstScreen(b,3801,41868543n).ceiling,19804866n);
  assert.equal(firstScreen(b,3846,41868543n).group,0n);
  assert.equal(firstScreen(b,0,0n).funded,0n);
  assert.equal(firstScreen(b,0,99999999n).funded,35000000n);
  assert.throws(()=>firstScreen(b,10001,5n));
  assert.throws(()=>firstScreen(b,0,-1n));
});
