import {Address,hash,Networks,scValToNative,TransactionBuilder,xdr} from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with {type:"json"};
import {check,type Recording} from "./late-check.ts";
import {codeOf,patiently,read} from "./stage.ts";
import {tick} from "./credit-tick.ts";
import {authentic} from "./verify-report.ts";
import pin from "./report-key.json" with {type:"json"};
import type {Study} from "./exit-model.ts";


export type PolicyRun=Recording & {
  keys:string[];
  rounds:{report:Study&Record<string,unknown>;proof:string;votes:{slot:number;sig:string}[]}[];
};
const wasm="e2dfbcfdac431243b365b385815db6573de54f83af01c15157356f433b714336";
export const adverseWasm="efada24a592e72d7bc8bd44c28f604c9f141325dfd9aa7bb2ffa8d2bc9690659";
const order="upload stage open direct one duplicate no_quorum approve large wallet aggregate after_draw replay expired return_wallet refresh recovered return_vault final".split(" ");
const amounts=[0,0,0,0,0,0,1,0,35,4,1,0,0,1,4,0,1,1,0];
const expected=["","","","Closed","NoQuorum","NoQuorum","NoQuorum","Accepted","ExitLimit","Lent","ExitLimit","Closed","Replay","Expired","Repaid","Accepted","Lent","Repaid","Closed"];
const methods=["","","open","probe","attest","attest","draw","attest","draw","draw","draw","probe","attest","draw","repay","attest","draw","repay","probe"];
const round=(i:number)=>i<7?0:i<15?1:2;
const vault=(i:number)=>[10,13,16,17].includes(i);
const unit=10000000n;
const bytes=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const hex=(b:Uint8Array)=>Array.from(b,n=>n.toString(16).padStart(2,"0")).join("");
export const readEvents=(preimage:string)=>xdr.InvokeHostFunctionSuccessPreImage.fromXDR(preimage,"base64").events.map(e=>({
  contract:e.contractId?Address.contract(e.contractId.value).toString():"",
  topics:e.body.v0.topics.map(t=>scValToNative(t)),data:scValToNative(e.body.v0.data)
}));



export async function replayPolicy(run:PolicyRun) {
 const {steps,keys,rounds}=run;
 const adverse=run.digest===adverseWasm;
 check(run.network==="testnet"&&(adverse||run.digest===wasm)&&steps.length===order.length&&new Set(steps.map(s=>s.hash)).size===order.length,"session");
 check(rounds.length===3&&keys.length===2&&keys[0]!==keys[1]&&keys.every(k=>/^[a-f0-9]{64}$/.test(k)),"committee");
 const v=steps.map((s,i)=>{
   check(s.label===order[i]&&/^[0-9a-f]{64}$/.test(s.hash)&&
     (!i||s.time>steps[i-1].time&&s.ledger>steps[i-1].ledger),"step "+i);
   return scValToNative(xdr.InvokeHostFunctionSuccessPreImage.fromXDR(s.preimage,"base64").returnValue);
 });
 const borrower=String(v[1]),{pool,oracle,stock,usd,quote}=v[2];

 const publisher=await crypto.subtle.importKey("spki",bytes(pin.spki),"Ed25519",false,["verify"]);
 const witnesses=await Promise.all(keys.map(k=>crypto.subtle.importKey("raw",
   Uint8Array.from(k.match(/../g)!,x=>parseInt(x,16)),"Ed25519",false,["verify"])));
 const ticks=await Promise.all(rounds.map(async({report,proof,votes},i)=>{
   check(await authentic(report),"signed report");
   const t=await tick(report);
   check(await crypto.subtle.verify("Ed25519",publisher,bytes(proof),t.bytes),"publisher proof");
   check(votes.map(v=>v.slot).join(",")===["0","0,1","1,2"][i],"distinct votes");
   const bound=Uint8Array.from([...t.bytes,...new Address(borrower).toScVal().toXDR()]);
   for(const vote of votes){
     check(vote.slot===0?vote.sig===proof:
       await crypto.subtle.verify("Ed25519",witnesses[vote.slot-1],bytes(vote.sig),bound),"vote");
   }
   const age=steps[[2,7,15][i]].time-report.started;
   check(age>=0&&age<60&&(!i||report.started>rounds[i-1].report.started),"round timing");
   return t;
 }));
 const matched=(q:typeof quote,i:number)=>["at","time","share","bid","count","qty","out"].every((k,j)=>q[k]===ticks[i].fields[j])&&hex(q.digest)===hex(ticks[i].hash);
 check(hex(v[0])===run.digest&&matched(quote,0),"opening");
 const deposits=readEvents(steps[2].preimage);
 for(const holder of [run.account,borrower])check(deposits.some(e=>e.contract===pool&&e.topics.join("/")==="supply_collateral/"+stock+"/"+holder&&e.data[0]===800000n),"matched collateral");
 check(deposits.some(e=>e.contract===oracle&&e.topics.join("/")==="listed/"+stock&&e.data.multiplier===quote.count&&e.data.price===BigInt(quote.share)*BigInt(quote.count)/10n**18n),"unit price");

 const rows=[];
 const requests=amounts.map(n=>BigInt(n)*unit);
 if(adverse){
   const raw=ticks[1].fields[6];
   const low=raw*9400n/10000n*9n/10n,high=raw*9500n/10000n*9n/10n;
   const same=low<4n*unit&&high>=4n*unit?4n*unit:(low+high)/2n;
   requests[8]=requests[9]=requests[14]=same;
 }
 for(let i=3;i<steps.length;i++){
   const s=steps[i],r=v[i],user=vault(i)?borrower:run.account;
   const events=readEvents(s.preimage),result=expected[i],amount=requests[i];
   const age=s.time-rounds[round(i)].report.started;
   const [at,,,,,,out]=ticks[round(i)].fields;
   const bps=adverse?(i===8?600:500):0;
   const cap=out*BigInt(10000-bps)/10000n*9n/10n;
   check(out*9n/10n>=4n*unit&&out*9n/10n<5n*unit,"observed range");
   if(methods[i]==="probe") check(r.join(",")==="1206,1206,1206,1204",s.label);
   if(methods[i]==="attest") check(r===result,s.label);
   if(methods[i]==="draw"){
     check(r.result===result&&r.at===at&&r.user===user&&r.status===4&&r.amount===amount&&r.limit===cap,s.label);
     check((age>=60)===(i===13)&&age>=0,s.label+" freshness");
     if(i!==6&&i!==13)check((r.before+amount>cap)===(result==="ExitLimit"),s.label+" ceiling");
     if(i===10)check(amount<=cap&&r.before>=requests[9],"combined exposure");
     check(result==="Lent"?r.after>=r.before+amount&&r.after<=cap:r.after===r.before,s.label+" debt");
   }
   if(result==="Lent"||result==="Repaid"){
     const draw=result==="Lent",action=draw?"borrow":"repay";
     const transfer=draw?pool+"/"+user:user+"/"+pool;
     check(events.length===(draw?4:2)&&events.some(e=>e.contract===pool&&e.topics.join("/")===action+"/"+usd+"/"+user&&e.data[0]===amount)&&
       events.some(e=>e.contract===usd&&e.topics.join("/")==="transfer/"+transfer&&e.data.amount===amount),s.label+" transfer");
     if(draw)check([0,3].every(j=>events[j].contract===pool&&events[j].topics.join("/")==="set_status/"+borrower&&events[j].data===(j?4:0)),s.label+" gate");
     else check(r>=0n&&r<10n,"residual debt");
   }else check(events.length===0,s.label+" unexpected events");
   rows.push({label:s.label,hash:s.hash,result,age,bps,before:methods[i]==="draw"?Number(r.before)/1e7:0,amount:Number(amount)/1e7,limit:Number(cap)/1e7});
 }
 return {pool:String(pool),oracle:String(oracle),borrower,rows,matched,requests,adverse};
}
export async function confirmedCall(s:Recording['steps'][number],source:string){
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
    response.source_account===source&&"source" in tx&&tx.source===source && response.ledger===s.ledger && Date.parse(response.created_at)===s.time*1000 &&
    JSON.stringify(result).includes('"success":"'+digest+'"'),s.label+" ledger result");
  const op=tx.operations[0];
  if(tx.operations.length!==1 || op.type!=="invokeHostFunction")throw Error(s.label);
  return op.func;
}
export async function ledgerCall(run:PolicyRun,i:number,source=run.account){
  const s=run.steps[i];
  const f=await confirmedCall(s,source);
  if(i===0)check(f.type==="hostFunctionTypeUploadContractWasm",s.label);

  else if(i===1){
    if(f.type!=="hostFunctionTypeCreateContractV2")throw Error(s.label);
    const {constructorArgs,executable}=f.createContractV2;
    const parts=scValToNative(constructorArgs[0]);
    const h=deployment.wasm;
    check(executable.type==="contractExecutableWasm" && hex(executable.wasmHash.value)===run.digest &&
      hex(parts.east)===run.keys[0]&&hex(parts.west)===run.keys[1]&&parts.owner===run.account&&parts.backstop===deployment.backstop &&
      hex(parts.oracle)===h.splitproof_oracle && hex(parts.pool)===h.blend_pool_v2 &&
      hex(parts.registry)===h.share_registry && hex(parts.dollar)===h.share_token && hex(parts.feed)===h.demo_feed,"fixture configuration");
  }else{
    if(f.type!=="hostFunctionTypeInvokeContract")throw Error(s.label);
    const call=f.invokeContract;

    return call;
  }
  return null;
}
async function verifyStep(run:PolicyRun,i:number,session:Awaited<ReturnType<typeof replayPolicy>>){
  const s=run.steps[i];
  const call=await ledgerCall(run,i);
  if(call){
    const args=call.args.map(x=>scValToNative(x));

    check(Address.fromScAddress(call.contractAddress).toString()===session.borrower&&String(call.functionName)===methods[i],s.label+" invocation");
    const j=round(i),record=run.rounds[j];
    if(i===2)check(args[0]===run.account&&session.matched(args[1],0)&&hex(args[2])===hex(bytes(record.proof)),"opening proof");
    if(methods[i]==="attest"){
      const votes=i===5?[...record.votes,...record.votes]:record.votes;
      check(session.matched(args[0],j)&&args[1].length===votes.length&&votes.every(({slot,sig},k)=>
        args[1][k].slot===slot&&hex(args[1][k].sig)===hex(bytes(sig))),s.label+" on-chain votes");
    }
    if(amounts[i])check(args[0]===run.account&&args[1]===vault(i)&&args[2]===session.requests[i],s.label+" request");
    if(methods[i]==="draw"&&session.adverse)check(args[3]===(i===8?600:500),s.label+" stress");
  }
}
export async function verifyDeployment(run:PolicyRun,session:{pool:string;oracle:string;borrower:string}){
  const [poolHash,oracleHash,stageHash,admin,config]=await Promise.all([
    codeOf(session.pool),codeOf(session.oracle),codeOf(session.borrower),
    patiently(()=>read(session.pool,"get_admin",[])),
    patiently(()=>read(session.pool,"get_config",[]))
  ]);
  check(poolHash===deployment.wasm.blend_pool_v2 && oracleHash===deployment.wasm.splitproof_oracle &&
    stageHash===run.digest && admin===session.borrower&&config.status===4&&config.oracle===session.oracle,"deployed Blend, stage and oracle");
}
export async function verifyPolicy(run:PolicyRun,progress=(_done:number)=>{}){
  const session=await replayPolicy(run);
  await verifyDeployment(run,session);
  let done=0;
  for(let i=0;i<run.steps.length;i+=3){
    await Promise.all(run.steps.slice(i,i+3).map(async(_,offset)=>{
      await verifyStep(run,i+offset,session);
      progress(++done);
    }));
  }
  return done;
}
