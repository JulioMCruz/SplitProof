import {Address,hash,Keypair,Networks,scValToNative,TransactionBuilder,xdr} from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with {type:"json"};
import {check,type Step} from "./late-check.ts";
import {payment} from "./committed-proof.ts";
import {confirmedCall,readEvents} from "./policy-receipts.ts";
import {checksum} from "./permissions.ts";
import {depthTest} from "./blend-depth.ts";
import {units} from "./exit-model.ts";
import sample from "./blend-depth-sample.json" with {type:"json"};

export type MandateRun = {network:string;operator:string;borrower:string;gate:string;stock:string;usd:string;feed:string;pool:string;digest:string;steps:(Step&{envelope:string})[]};
export const gateWasm="1dca327d624c5578f934047511d14b2c598aefbc4cb3f024bd70239c732d4b40";
const receiptPin="e723d54c81cf4c0130cd7e3dd78fb1e0f13932d97f63bf9ac3b7cb9557b0da8a";
const labels="feed cash collateral pool price0 queue0 reserve0 price1 queue1 reserve1 open mint_cash fund mint_stock interest post direct_before upload gate before nominate pending activate blocked excess paid repeat relocked return accept restored reopen retired direct_after repay close final".split(" ");
const calls="create create create create set_price queue_set_reserve set_reserve set_price queue_set_reserve set_reserve set_status mint submit mint mint submit submit upload create inspect propose_admin inspect activate probe draw draw draw probe hand_back accept_admin inspect set_status draw submit submit set_status inspect".split(" ");
const byBorrower=new Set("post direct_before blocked excess paid repeat relocked retired direct_after repay".split(" "));
export function signer(run:MandateRun,label:string){return byBorrower.has(label)?run.borrower:run.operator}
const hex=(v:Uint8Array)=>Array.from(v,b=>b.toString(16).padStart(2,"0")).join("");
export function replayMandate(run:MandateRun){
 const {steps,operator,borrower,pool,gate,feed,stock,usd}=run;
 check(run.network==="testnet" && run.digest===gateWasm && operator!==borrower && gate!==pool &&
   steps.length===labels.length && new Set(steps.map(s=>s.hash)).size===steps.length,"testnet and identities");
 const limit=units(depthTest(sample.book,sample.book.positions[1].account,"100",4500).scenario.proposed);
 const w=deployment.wasm;
 const addresses:Record<string,string>={feed,cash:usd,collateral:stock,pool,gate};
 const programs:Record<string,string>={feed:w.demo_feed,cash:w.share_token,collateral:w.share_token,pool:w.blend_pool_v2,gate:gateWasm};
 const outputs=steps.map((s,k)=>{
  const label=labels[k],source=signer(run,label),method=calls[k];
  check(s.label===label && s.ledger>0 && s.time>0 && (!k||(steps[k-1].ledger<s.ledger && steps[k-1].time<s.time)),label+" order");
  const tx=TransactionBuilder.fromXDR(s.envelope,Networks.TESTNET);
  check("source" in tx && tx.source===source && hex(tx.hash())===s.hash && tx.signatures.length===1 &&
    Keypair.fromPublicKey(source).verify(tx.hash(),tx.signatures[0].signature),label+" signer");
  const op=tx.operations[0];
  if(tx.operations.length!==1||op.type!=="invokeHostFunction"||op.source)throw Error(label+" operation");
  const f=op.func;
  const result=scValToNative(xdr.InvokeHostFunctionSuccessPreImage.fromXDR(s.preimage,"base64").returnValue);
  if(method==="create"){
    if(f.type!=="hostFunctionTypeCreateContractV2")throw Error(label+" deployment");
    const {constructorArgs,executable}=f.createContractV2;
    const a=constructorArgs.map(x=>scValToNative(x));
    check(result===addresses[label] && executable.type==="contractExecutableWasm" && hex(executable.wasmHash.value)===programs[label],label+" WASM");
    if(label==="pool")check(a[0]===operator && a[2]===feed && a[6]===deployment.backstop,"existing pool");
    if(label==="gate")check(a.length===5 && a[0]===pool && a[1]===operator && a[2]===borrower && a[3]===usd && a[4]===limit,"operator-approved ceiling");
  }else if(method==="upload"){
    check(f.type==="hostFunctionTypeUploadContractWasm" && hex(hash(f.wasm))===gateWasm && hex(result)===gateWasm,"uploaded program");
  }else{
    if(f.type!=="hostFunctionTypeInvokeContract")throw Error(label+" call");
    const target=["inspect","activate","probe","draw","hand_back"].includes(method)?gate:
      method==="set_price"?feed:method==="mint"?(label==="mint_stock"?stock:usd):pool;
    const c=f.invokeContract,a=c.args.map(x=>scValToNative(x));
    check(Address.fromScAddress(c.contractAddress).toString()===target && c.functionName.toString()===method,label+" destination");
    if(label==="nominate")check(a[0]===gate,"nominee");
    if(method==="set_status")check(a[0]===(label==="close"?4:0),label+" status");
    if(method==="draw")check(a[0]===(label==="excess"?limit+1n:label==="retired"?10000000n:limit) && result===(label==="paid"?limit:0n),label+" payout");
    if(method==="probe")check(result.join(",")==="1206,1206,1206,1204",label+" Blend refusal codes");
    if(["excess","repeat","retired","blocked","relocked"].includes(label))check(!readEvents(s.preimage).length,label+" no transfers");
  }
  return result;
 });
 const get=(label:string)=>steps[labels.indexOf(label)];
 const result=(label:string)=>outputs[labels.indexOf(label)];
 for(const label of ["before","pending","activate","return","restored","final"]){
  const active=label==="activate",returning=label==="return",early=["before","pending"].includes(label);
  const expected=[active||returning?gate:operator,early?0:4,feed,early||active?0n:limit,early?0:active?1:2];
  check(result(label).length===5 && expected.every((x,i)=>result(label)[i]===x),label+" authority and oracle");
 }
 for(const label of ["direct_before","direct_after"])payment(get(label),usd,pool,borrower,10000000n);
 const events=readEvents(get("paid").preimage);
 check(events.map(x=>x.topics[0]).join()==="set_status,borrow,transfer,set_status" &&
   events[0].contract===pool && events[3].contract===pool && events[0].data===0 && events[3].data===4,"atomic relock");
 payment(get("paid"),usd,pool,borrower,limit);
 check(Object.keys(result("repay").liabilities).length===0,"cleared debt");
 check(checksum(run)===receiptPin,"published recording");
 return {limit,count:steps.length,pool,gate,operator,borrower};
}
export async function confirmMandate(run:MandateRun){
 replayMandate(run);
 for(let i=0;i<run.steps.length;i+=4)await Promise.all(run.steps.slice(i,i+4).map(s=>confirmedCall(s,signer(run,s.label))));
 return run.steps.length;
}
