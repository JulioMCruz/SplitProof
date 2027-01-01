import {Address,hash,Keypair,Networks,scValToNative,TransactionBuilder,xdr} from "@stellar/stellar-sdk";
import {check,type Step} from "./late-check.ts";
import {confirmedCall} from "./policy-receipts.ts";
import {payment} from "./committed-proof.ts";
import {checksum} from "./permissions.ts";
import {depthTest} from "./blend-depth.ts";
import {units} from "./exit-model.ts";
import sample from "./blend-depth-sample.json" with {type:"json"};
import deployment from "../../deployments/testnet.json" with {type:"json"};

export const fundedHash="017511f7eae6363e21c8ee98e1998f857820f47ea48e8779c14857545e561b07";
const recording="91160377e67d904c3f38f48ac9922c6ebeb3a05b2e128418b188866351e8de7f";
const bookHash="9b5551ee723972fd81fce3bd39ea65012e726ee8d38577eac0e62462563027b0";
const hex=(v:Uint8Array)=>Array.from(v,b=>b.toString(16).padStart(2,"0")).join("");
type People = Record<"lender"|"maker"|"first"|"second",string>;
type Desk = {pool:string;stock:string;usd:string;feed:string;people:People;pricing:string};
export type FundedRun={network:string;digest:string;people:People;pricing:string;desk:Desk;contract:string;steps:(Step&{envelope:string})[]};
const min=(a:bigint,b:bigint)=>a<b?a:b;
const scenario=(i:number)=>depthTest(sample.book,sample.book.positions[i].account,"100",4500).scenario;

// Check every call against an independent order ledger in integer token units.
export function replayFunded(run:FundedRun){
 const {steps,contract,people,pricing,desk}=run;
 const {first:B,second:C,maker,lender}=people;
 const {pool,usd,stock}=desk;
 check(run.network==="testnet"&&run.digest===fundedHash&&pricing==="CBI3CVQKJ52MFQPX2DASU7X27Q47NSTJQ2NHUOVWIBJNT5THMY5RARV7"&&
  new Set([B,C,maker,lender]).size===4&&steps.length===23&&new Set(steps.map(s=>s.hash)).size===23,"funded session");
 let index=0;
 const sources:string[]=[];
 function next(label:string,source:string){
   const i=index++, s=steps[i];
   sources.push(source);
   check(s.label===label&&(!i||steps[i-1].ledger<s.ledger&&steps[i-1].time<s.time),label);
   const tx=TransactionBuilder.fromXDR(s.envelope,Networks.TESTNET);
   check("source" in tx&&tx.source===source&&hex(tx.hash())===s.hash&&tx.signatures.length===1&&
    Keypair.fromPublicKey(source).verify(tx.hash(),tx.signatures[0].signature),label+" signature");
   const op=tx.operations[0];
   if(tx.operations.length!==1||op.type!=="invokeHostFunction"||op.source)throw Error(label+" operation");
   const pre=xdr.InvokeHostFunctionSuccessPreImage.fromXDR(s.preimage,"base64");
   return {s,f:op.func,v:scValToNative(pre.returnValue),events:pre.events};
 }
 function call(label:string,source:string,name:string,...args:(string|bigint|boolean|number)[]){
   const r=next(label,source);
   if(r.f.type!=="hostFunctionTypeInvokeContract")throw Error(label+" method");
   const c=r.f.invokeContract;
   check(Address.fromScAddress(c.contractAddress).toString()===contract&&c.functionName.toString()===name&&
     args.length===c.args.length&&args.every((a,j)=>a==="book"?hex(hash(c.args[j].toXDR()))===bookHash:scValToNative(c.args[j])===a),label+" inputs");
   return r;
 }
 const upload=next("upload",lender);
 check(upload.f.type==="hostFunctionTypeUploadContractWasm"&&hex(hash(upload.f.wasm))===fundedHash&&hex(upload.v)===fundedHash,"WASM");
 const {f,v}=next("create",lender);
 if(f.type!=="hostFunctionTypeCreateContractV2")throw Error("funded deployment");
 const {constructorArgs,executable}=f.createContractV2;
 const [actors,quote,token,blend,feed,stop]=constructorArgs.map(a=>scValToNative(a));
 check(v===contract&&executable.type==="contractExecutableWasm"&&hex(executable.wasmHash.value)===fundedHash&&
  constructorArgs.length===6&&checksum(actors)===checksum(people)&&quote===pricing&&hex(token)===deployment.wasm.share_token&&
  hex(blend)===deployment.wasm.blend_pool_v2&&hex(feed)===deployment.wasm.demo_feed&&stop===deployment.backstop,"funded dependencies");
 const seed=call("seed",lender,"seed");
 check(checksum(seed.v)===checksum(desk)&&checksum(desk.people)===checksum(people)&&desk.pricing===pricing,"pool");
 payment(seed.s,usd,lender,pool,2000000000n);
 const b=scenario(1),c=scenario(2),group=units(b.sharedRoom);
 let round=0,budget=0n,used=0n,locked=0n,spent=0n,open=0,expires=0;
 const lots=new Map<string,bigint>();
 function order(o:Record<string,unknown>){
   check(o.round===round&&o.budget===budget&&o.cut===4500&&o.expires===expires&&o.used===used&&o.locked===locked&&
    o.open===open&&o.spent===spent&&!o.closed&&spent<=locked&&locked<=budget&&used<=group,"order "+steps[index-1].label);
 }
 function fund(n:bigint){
   round++;budget=n*10000000n;used=locked=spent=0n;lots.clear();
   const {s,v}=call("fund"+n,maker,"fund",round,budget,4500);
   expires=s.ledger+120;
   payment(s,usd,maker,contract,budget);
   order(v);
 }
 function draw(label:string,user:string,want:bigint,r=round){
   const {s,v,events}=call(label,user,"draw",r,user,want,"book");
   const inactive=r!==round||s.ledger>=expires;
   const skip=inactive||lots.has(user);
   const proposed=skip?0n:units((user===B?b:c).proposed);
   const shared=skip?0n:group-used;
   const funded=skip?0n:(budget-locked)*855n/1000n;
   const limit=min(min(proposed,shared),funded);
   const code=inactive?1:skip?2:want>limit?3:0;
   const paid=code?0n:want, lot=(paid*1000n+854n)/855n;
   check(v.code===code&&v.proposed===proposed&&v.shared===shared&&v.funded===funded&&v.limit===limit&&v.paid===paid&&v.lot===lot,label+" quote");
   if(code===0){
     used+=paid;locked+=lot;open++;lots.set(user,lot);
     payment(s,stock,user,pool,lot*2n);
     payment(s,usd,pool,user,paid);
   }else check(events.length===0,label+" no transfers");
   order(v.order);
   return paid;
 }
 function close(label:string,user:string,sell:boolean){
   const {s,v}=call(label,user,"close",round,user,sell);
   const lot=lots.get(user)!;
   const cost=sell?lot:0n;
   open--;spent+=cost;
   check(v.paid>0n&&v.paid<=lot&&v.cost===cost&&v.stock===cost*2n,label);
   payment(s,stock,pool,user,lot*2n);
   payment(s,usd,user,pool,lot);
   if(v.paid<lot)payment(s,usd,pool,user,lot-v.paid);
   if(sell){
    payment(s,usd,contract,user,lot);
    payment(s,stock,user,maker,lot*2n);
   }
   order(v.order);
 }
 function release(label:string){
   const {s,v,events}=call(label,maker,"release",round);
   const refund=open?0n:budget-spent;
   check(v[0]===(open===0)&&v[1]===refund&&(open?v[2]>0n:v[2]===0n),label+" debt");
   if(refund)payment(s,usd,contract,maker,refund);
   else check(events.length===0,label+" no refund");
 }
 fund(70n);
 draw("overB",B,534448540n);
 check(draw("payB",B,534448539n)===group,"exact group cap");
 draw("repeatB",B,1n);
 draw("blockedC",C,1n);
 release("earlyRefund");
 close("repayB",B,false);
 draw("afterRepay",B,1n);
 release("refund70");
 fund(60n);
 draw("oldRound",B,1n,1);
 draw("partialB",B,427500000n);
 draw("overC",C,100000000n);
 draw("edgeC",C,85500001n);
 draw("payC",C,85500000n);
 draw("repeatC",C,1n);
 close("sellB",B,true);
 release("lockedRefund");
 close("sellC",C,true);
 release("finish");
 check(used===513000000n&&spent===budget&&open===0&&index===steps.length,"settled");
 check(checksum(run)===recording,"published funded recording");
 return sources;
}
export async function confirmFunded(run:FundedRun,progress?:(n:number)=>void){
 const sources=replayFunded(run);
 for(let i=0;i<run.steps.length;i+=4){
   await Promise.all(run.steps.slice(i,i+4).map((s,j)=>confirmedCall(s,sources[i+j])));
   progress?.(Math.min(i+4,run.steps.length));
 }
 return run.steps.length;
}
