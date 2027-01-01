import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {matrix} from "./permissions.ts";
import {replayMandate, signer, type MandateRun} from "./mandate-proof.ts";
import evidence from "../public/permissions.json" with {type:"json"};
import proof from "../public/mandate.json" with {type:"json"};
const observations=evidence.pools.map(row=>JSON.parse(readFileSync(new URL("../public/pools/screen-"+row.pool+".json",import.meta.url),"utf8")));
test("four registered public pools have three kinds of administrator and zero grants",()=>{
 const rows=matrix(evidence,observations);
 assert.deepEqual(rows.map(r=>r.kind),["Status controller","Governance","Status controller","Account"]);
 assert.deepEqual(rows.map(r=>r.status),[0,3,0,0]);
 assert(rows.every(r=>!r.delegated && r.permission==="Read only"));
});
test("do not substitute a controller, interface, observation or snapshot",()=>{
 const x=structuredClone(evidence);
 x.pools[0].admin=x.pools[3].admin;
 assert.throws(()=>matrix(x,observations));
 assert.throws(()=>matrix(evidence,observations.slice().reverse()));
 const altered=structuredClone(evidence);
 altered.code[altered.pools[0].adminHash! as keyof typeof altered.code].push("propose_admin");
 assert.throws(()=>matrix(altered,observations));
 assert.throws(()=>matrix({...evidence,ledger:evidence.ledger+1},observations));
});
test("operator and borrower sign different portions of the full handover",()=>{
 const r=replayMandate(proof);
 assert.equal(r.limit,534448539n);
 assert.equal(r.count,37);
 assert.notEqual(r.operator,r.borrower);
 assert.equal(signer(proof,"activate"),r.operator);
 assert.equal(signer(proof,"paid"),r.borrower);
 assert.equal(signer(proof,"accept"),r.operator);
});
function reject(edit:(p:MandateRun)=>void){
 const p=structuredClone(proof);edit(p);assert.throws(()=>replayMandate(p));
}
test("reject wrong signer, network, pool, program and corrupted envelope",()=>{
 reject(p=>p.operator=p.borrower);
 reject(p=>p.borrower=proof.operator);
 reject(p=>p.network="public");
 reject(p=>p.pool=p.gate);
 reject(p=>p.digest="0".repeat(64));
 reject(p=>p.steps[16].envelope=p.steps[33].envelope);
});
test("reject a substituted transfer, missing restoration, false lock or duplicate result",()=>{
 reject(p=>p.steps[25].preimage=p.steps[24].preimage);
 reject(p=>p.steps.splice(30,1));
 reject(p=>p.steps[36].preimage=p.steps[19].preimage);
 reject(p=>p.steps[27]=p.steps[23]);
 reject(p=>p.steps[0].time--);
});
