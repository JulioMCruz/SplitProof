import {Address,hash,Networks,scValToNative,TransactionBuilder,xdr} from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with {type:"json"};
import {check,type Recording} from "./late-check.ts";
import {codeOf,patiently,read} from "./stage.ts";
import {tick} from "./credit-tick.ts";
import {authentic} from "./verify-report.ts";
import pin from "./report-key.json" with {type:"json"};
import type {Study} from "./exit-model.ts";

export type ExitRun=Recording & {proof:string;report:Study&Record<string,unknown>};
const wasm="c9b0315b8a9bb555f0e56315f1048a8204d09728b492042d2795fa95de6d342f";
const order=["upload","stage","open","initial","control","protected","smaller","aggregate","expired","repay","returnControl"];
const amounts=[0,0,0,0,35,35,4,1,1,4,35];
const results=["","","","Ready","Lent","ExitLimit","Lent","ExitLimit","Expired","Repaid","Repaid"];
const methods=["","","open","initial","draw","draw","draw","draw","draw","repay","repay"];
const unit=10000000n;
const bytes=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const hex=(b:Uint8Array)=>Array.from(b,n=>n.toString(16).padStart(2,"0")).join("");
const readEvents=(preimage:string)=>xdr.InvokeHostFunctionSuccessPreImage.fromXDR(preimage,"base64").events.map(e=>({
  contract:e.contractId?Address.contract(e.contractId.value).toString():"",
  topics:e.body.v0.topics.map(t=>scValToNative(t)),data:scValToNative(e.body.v0.data)
}));


export async function replayExit(run:ExitRun) {
 const {report,steps,proof}=run;
 check(run.network==="testnet"&&run.digest===wasm&&steps.length===order.length&&new Set(steps.map(s=>s.hash)).size===order.length,"session");
 check(await authentic(report),"signed report");
 const t=await tick(report);
 const key=await crypto.subtle.importKey("spki",bytes(pin.spki),"Ed25519",false,["verify"]);
 check(await crypto.subtle.verify("Ed25519",key,bytes(proof),t.bytes),"testnet signature");
 const v=steps.map((s,i)=>{
   check(s.label===order[i]&&/^[0-9a-f]{64}$/.test(s.hash)&&
     (!i||s.time>steps[i-1].time&&s.ledger>steps[i-1].ledger),"step "+i);
   return scValToNative(xdr.InvokeHostFunctionSuccessPreImage.fromXDR(s.preimage,"base64").returnValue);
 });
 const borrower=String(v[1]),{pool,oracle,stock,usd,quote}=v[2];
 const matched=(q:typeof quote)=>["at","time","share","bid","count","qty","out"].every((k,i)=>q[k]===t.fields[i])&&hex(q.digest)===hex(t.hash);
 check(hex(v[0])===wasm&&matched(quote)&&steps[2].time>=report.started&&steps[2].time-report.started<60,"opening quote");
 const deposits=readEvents(steps[2].preimage);
 for(const holder of [run.account,borrower])check(deposits.some(e=>e.contract===pool&&e.topics.join("/")==="supply_collateral/"+stock+"/"+holder&&e.data[0]===quote.qty),"matched collateral");
 check(deposits.some(e=>e.contract===oracle&&e.topics.join("/")==="listed/"+stock&&e.data.multiplier===quote.count&&e.data.price===BigInt(quote.share)*BigInt(quote.count)/10n**18n),"unit price");
 const cap=BigInt(quote.out)*9n/10n;
 check(cap>=4n*unit&&cap<5n*unit,"demonstration range");
 const rows=[];
 for(let i=3;i<steps.length;i++){
    const s=steps[i],r=v[i],control=i===4||i===10,user=control?run.account:borrower;
    const age=s.time-report.started,amount=BigInt(amounts[i])*unit;
    const action=r.result==="Lent"?"borrow":r.result==="Repaid"?"repay":null;
    const events=readEvents(s.preimage);
    check(r.result===results[i]&&r.control===control&&r.limit===cap&&r.amount===amount&&hex(r.digest)===hex(t.hash),s.label);
    check((age>=60)===(i>=8)&&r.balance===BigInt([0,0,0,0,35,0,4,4,4,0,0][i])*unit,s.label+" age and balance");
    if(!control&&i>=5&&i<=7)check((r.before+amount>cap)===(r.result==="ExitLimit"),"aggregate limit");
    if(!action)check(events.length===0&&r.before===r.after,s.label+" no draw");
    else {
      const transfer=action==="borrow"?pool+"/"+user:user+"/"+pool;
      check(events.some(e=>e.contract===pool&&e.topics.join("/")===action+"/"+usd+"/"+user&&e.data[0]===amount)&&
        events.some(e=>e.contract===usd&&e.topics.join("/")==="transfer/"+transfer&&e.data.amount===amount),s.label+" transfer");
      check(action==="borrow"?r.after>r.before:r.after<r.before,s.label+" debt");
    }
    check(r.after>=r.balance&&r.after-r.balance<unit,"principal and interest");
    rows.push({label:s.label,hash:s.hash,age,result:String(r.result),amount:amounts[i],debt:Number(r.after)/1e7});
 }
 return {pool:String(pool),oracle:String(oracle),borrower,rows,matched,cap:Number(cap)/1e7};
}
async function verifyStep(run:ExitRun,i:number,session:Awaited<ReturnType<typeof replayExit>>){
  const s=run.steps[i];
  const response=await patiently(async()=>{
    const r=await fetch("https://horizon-testnet.stellar.org/transactions/"+s.hash,{signal:AbortSignal.timeout(12000)});
    if(!r.ok)throw Error("Horizon unavailable");
    return r.json();
  });
  const tx=TransactionBuilder.fromXDR(response.envelope_xdr,Networks.TESTNET);
  const raw=Uint8Array.from(atob(s.preimage),v=>v.charCodeAt(0));
  const digest=hex(hash(raw as Parameters<typeof hash>[0]));
  const result=xdr.TransactionResult.fromXDR(response.result_xdr,"base64");
  check(response.successful && response.hash===s.hash && hex(tx.hash())===s.hash &&
    response.source_account===run.account && response.ledger===s.ledger && Date.parse(response.created_at)===s.time*1000 &&
    JSON.stringify(result).includes('"success":"'+digest+'"'),s.label+" ledger result");
  const op=tx.operations[0];
  if(tx.operations.length!==1 || op.type!=="invokeHostFunction")throw Error(s.label);
  const f=op.func;
  if(i===0)check(f.type==="hostFunctionTypeUploadContractWasm",s.label);

  else if(i===1){
    if(f.type!=="hostFunctionTypeCreateContractV2")throw Error(s.label);
    const {constructorArgs,executable}=f.createContractV2;
    const parts=scValToNative(constructorArgs[0]);
    const h=deployment.wasm;
    check(executable.type==="contractExecutableWasm" && hex(executable.wasmHash.value)===wasm &&
      parts.owner===run.account&&parts.backstop===deployment.backstop &&
      hex(parts.oracle)===h.splitproof_oracle && hex(parts.pool)===h.blend_pool_v2 &&
      hex(parts.registry)===h.share_registry && hex(parts.dollar)===h.share_token && hex(parts.feed)===h.demo_feed,"fixture configuration");
  }else{
    if(f.type!=="hostFunctionTypeInvokeContract")throw Error(s.label);
    const call=f.invokeContract;

    const args=call.args.map(x=>scValToNative(x));
    check(Address.fromScAddress(call.contractAddress).toString()===session.borrower&&String(call.functionName)===methods[i]&&args[0]===run.account,s.label+" invocation");
    if(i===2)check(session.matched(args[1])&&hex(args[2])===hex(bytes(run.proof)),"attestation in ledger");
    if(i>=4)check(args[1]===(i===4||i===10)&&args[2]===BigInt(amounts[i])*unit,s.label+" request");
  }
}
export async function verifyExit(run:ExitRun,progress=(_done:number)=>{}){
  const session=await replayExit(run);
  const [poolHash,oracleHash,stageHash,config]=await Promise.all([
    codeOf(session.pool),codeOf(session.oracle),codeOf(session.borrower),
    patiently(()=>read(session.pool,"get_config",[]))
  ]);
  check(poolHash===deployment.wasm.blend_pool_v2 && oracleHash===deployment.wasm.splitproof_oracle &&
    stageHash===run.digest && config.oracle===session.oracle,"deployed Blend, stage and oracle");
  let done=0;
  for(let i=0;i<run.steps.length;i+=3){
    await Promise.all(run.steps.slice(i,i+3).map(async(_,offset)=>{
      await verifyStep(run,i+offset,session);
      progress(++done);
    }));
  }
  return done;
}
