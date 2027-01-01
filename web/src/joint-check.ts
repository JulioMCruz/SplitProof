import {Address,hash,Keypair,Networks,scValToNative,TransactionBuilder,xdr} from "@stellar/stellar-sdk";
import {check,type Step} from "./late-check.ts";
import {confirmedCall} from "./policy-receipts.ts";
import {checksum} from "./permissions.ts";
import {depthTest} from "./blend-depth.ts";
import {units,decimal} from "./exit-model.ts";
import {poolRequests,poolExposure} from "../../sdk/src/pool-exposure.ts";
import sample from "./blend-depth-sample.json" with {type:"json"};

export const jointHash="e3b8e3df0fc683a1deff214673c0976d1d98d49ca75adc775b525bdc7b5a3836";
export const gridHash="96f26068aae10eb89c3e7ff8a4280da89fa7874a721172dde7513954a17379e0";
const recording="7f5956c4435c845e3f60ce581be420e0e69c754f0d03e2ad8f6f2f3919fa7423";
const bookHash="9b5551ee723972fd81fce3bd39ea65012e726ee8d38577eac0e62462563027b0";
const hex=(v:Uint8Array)=>Array.from(v,b=>b.toString(16).padStart(2,"0")).join("");
export type RunB={network:string;digest:string;source:string;contract:string;steps:(Step&{envelope:string})[]};
const cuts=[0,4054,4055,4500,5500,0];
const account=sample.book.positions[1].account;

export function replayB(run:RunB){
  const {source,contract,steps}=run;
  check(run.network==="testnet"&&run.digest===jointHash&&steps.length===8,"testnet depth run");
  const rows=[];
  for(const [i,s] of steps.entries()){
    const id=i===0?"upload":i===1?"create":i===7?"recover":"cut-"+cuts[i-2];
    check(s.label===id && (!i || steps[i-1].ledger<s.ledger && steps[i-1].time<s.time),"depth order");
    const tx=TransactionBuilder.fromXDR(s.envelope,Networks.TESTNET);
    check("source" in tx && tx.source===source && hex(tx.hash())===s.hash && tx.signatures.length===1 &&
      Keypair.fromPublicKey(source).verify(tx.hash(),tx.signatures[0].signature),"depth signer");
    const op=tx.operations[0];
    if(tx.operations.length!==1||op.type!=="invokeHostFunction"||op.source)throw Error("depth operation");
    const f=op.func;
    const pre=xdr.InvokeHostFunctionSuccessPreImage.fromXDR(s.preimage,"base64");
    const result=scValToNative(pre.returnValue);
    if(i===0){
      check(f.type==="hostFunctionTypeUploadContractWasm"&&hex(hash(f.wasm))===jointHash&&hex(result)===jointHash,id);
    }else if(i===1){
      if(f.type!=="hostFunctionTypeCreateContractV2")throw Error("deployment");
      const {constructorArgs,executable}=f.createContractV2;
      check(result===contract && !constructorArgs.length && executable.type==="contractExecutableWasm" &&
        hex(executable.wasmHash.value)===jointHash,id);
    }else{
      if(f.type!=="hostFunctionTypeInvokeContract")throw Error("depth call");
      const c=f.invokeContract,cut=cuts[i-2];
      check(Address.fromScAddress(c.contractAddress).toString()===contract&&c.functionName.toString()==="quote_b"&&
        c.args.length===2&&hex(hash(c.args[0].toXDR()))===bookHash&&c.args[1].type==="scvU32"&&
        scValToNative(c.args[1])===cut&&result.cut===cut&&pre.events.length===0,"pinned inputs");
      const r=depthTest(sample.book,account,"100",cut).scenario;
      check(result.together===units(r.together)&&result.account===units(r.accountRoom)&&
        result.group===units(r.sharedRoom)&&result.offer===units(r.proposed)&&
        result.valuation===units(r.valuation)&&result.deficit===units(r.deficit),"six B outputs");
      rows.push({cut,offer:r.proposed,hash:s.hash,ledger:s.ledger});
    }
  }
  check(checksum(run)===recording,"published B recording");
  return rows;
}
export async function confirmB(run:RunB){
  replayB(run);
  for(let i=0;i<run.steps.length;i+=4)await Promise.all(run.steps.slice(i,i+4).map(s=>confirmedCall(s,run.source)));
  return run.steps.length;
}

// Compare the SDK's one-order path, without a repeated threshold search.
export async function gridB(csv:string,progress?:(count:number)=>void){
  const [header,...rows]=csv.trimEnd().split("\n");
  check(rows.length===9901&&header==="cutBps,together,account,group,deficit,offer,valuation","B columns");
  const full=units(sample.book.together);
  for(const [i,row] of rows.entries()){
    const together=decimal(full*BigInt(10000-i)/10000n);
    const book={...sample.book,together,shockBps:0};
    const {deficit,valuation}=poolExposure({...book,requested:"100"});
    const [r]=poolRequests(book,[{account,requested:"100"}]).results;
    check(row===[i,...[together,r.accountRoom,r.sharedRoom,deficit,r.proposed,valuation].map(units)].join(","),"B cut "+i);
    if(progress&&i%500===0){progress(i+1);await new Promise(resolve=>setTimeout(resolve,0));}
  }
  return rows.length;
}
