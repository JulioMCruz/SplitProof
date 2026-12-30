import {Address,Networks,TransactionBuilder,scValToNative,hash} from "@stellar/stellar-sdk";
import {STOCKS,STAND_IN,ROBINHOOD_RPC} from "./stocks.ts";
import deployment from "../../deployments/testnet.json" with {type:"json"};

type Head={number:string;hash:string;time:number};
type Batch={tokens:string[];checked:number;attempt:number;retry:{hash:string;confirmedAt:number;slot:number;recovered:number;blocks:Head[]}};
type Run={actor:string;network:string;code:string;guard:string;registry:string;slot:number;attempt:number;
  steps:{label:string;hash:string;time:number;ledger:number;stroops:number}[];tokens:string[];batches:Batch[];repeat:{state:string;recovered:number}};
function check(ok:unknown):asserts ok{if(!ok)throw Error("Inconsistent testnet record");}
const hex=(v:Uint8Array)=>Array.from(v,x=>x.toString(16).padStart(2,"0")).join("");
export function validateRun(run:Run){
  const n=run.batches.length;
  check(run.code==="964f267a6a29a2dee1b2fc817b3fddb813eaeb35e1f5d47f1af359743380a19c");
  check(run.steps.slice(0,3).map(s=>s.label).join()==="upload,guard,registry");
  check(run.network==="testnet"&&run.registry!==deployment.registry&&run.steps.length===3+n*2&&n>0);
  check(new Set(run.steps.map(s=>s.hash)).size===run.steps.length);
  check(run.steps.every((s,i)=>Number.isSafeInteger(s.stroops)&&s.stroops>0&&/^[0-9a-f]{64}$/.test(s.hash)&&(!i||
    s.time>run.steps[i-1].time&&s.ledger>run.steps[i-1].ledger)));
  check(new Set(run.tokens).size===run.tokens.length && run.tokens.join()===run.batches.flatMap(g=>g.tokens).join());
  check(run.slot===run.steps[2+n].time+5&&run.attempt>=run.slot&&run.repeat.state==="current"&&run.repeat.recovered===0);
  for(const [i,g] of run.batches.entries()){
    const start=run.steps[i+3],end=run.steps[n+3+i];
    const {retry:r}=g;
    check(start.label==="initial"&&end.label==="recovered"&&g.checked===start.time&&g.checked<run.slot&&r.hash===end.hash);
    check(r.slot===run.slot&&r.confirmedAt===end.time&&g.attempt>=run.attempt&&g.attempt<=end.time&&r.recovered===g.tokens.length);
    const [a,b]=r.blocks;
    check(g.tokens.length>0 && g.tokens.length<=12 && r.blocks.length===2 && end.time-run.slot<=900);
    check(r.blocks.every(h=>/^0x[0-9a-f]{64}$/i.test(h.hash)));
    check(a.time>=run.slot&&b.time>a.time&&b.time<=end.time&&end.time-b.time<=60&&BigInt(b.number)>BigInt(a.number)&&a.hash!==b.hash);
  }
  return run.steps.at(-1)!.time-run.attempt;
}
export async function verifyRecovery(run:Run,progress=(_n:number)=>{}){
  validateRun(run);
  const n=run.batches.length;
  const stock=[...STOCKS,STAND_IN];
  const initial=new Map<string,{before:bigint;after:bigint;origin:string;effective_at:bigint}>();
  for(const [i,step] of run.steps.entries()){
    const response=await fetch("https://horizon-testnet.stellar.org/transactions/"+step.hash,{signal:AbortSignal.timeout(15000)});
    check(response.ok);
    const r=await response.json();
    const tx=TransactionBuilder.fromXDR(r.envelope_xdr,Networks.TESTNET);
    check(r.successful&&Number(r.fee_charged)===step.stroops&&r.hash===step.hash&&r.ledger===step.ledger&&r.source_account===run.actor&&
      hex(tx.hash())===step.hash&&Date.parse(r.created_at)===step.time*1000&&tx.operations.length===1);
    const op=tx.operations[0];check(op.type==="invokeHostFunction");
    if(i===0){
      check(op.func.type==="hostFunctionTypeUploadContractWasm");
      check(hex(hash(op.func.wasm as Parameters<typeof hash>[0]))===run.code);
    }else if(i<3){
      check(op.func.type==="hostFunctionTypeCreateContractV2");
      const code=op.func.createContractV2.executable;
      check(code.type==="contractExecutableWasm"&&hex(code.wasmHash.value)===(i===1?run.code:deployment.wasm.share_registry));
    }else{
      check(op.func.type==="hostFunctionTypeInvokeContract");
      const call=op.func.invokeContract;
      const args=call.args.map(a=>scValToNative(a));
      const writing=i<3+n;
      const batch=run.batches[(i-3)%n];
      check(Address.fromScAddress(call.contractAddress).toString()===(writing?run.registry:run.guard));
      check(String(call.functionName)===(writing?"report":"recover"));
      if(writing)check(args[0]===run.actor);
      else check(args[0]===run.registry&&args[1]===run.actor&&Number(args[2])===run.slot&&Number(args[3])===batch.retry.blocks[1].time);
      const entries=args[writing?1:4];
      check(entries.length===batch.tokens.length);
      for(const [index,item] of entries.entries()){
        const token=batch.tokens[index];
        const source=stock.find(s=>s.stellar===token);
        check(source&&item.token===token);
        if(writing){
          check(item.count.origin==="eip155:4663/erc20:"+source.origin&&item.count.before===item.count.after);
          initial.set(token,item.count);
        }else{
          const rec=initial.get(token);
          check(rec&&item.checked===BigInt(batch.checked)&&item.origin===rec.origin&&item.multiplier===rec.after&&item.effective===rec.effective_at);
        }
      }
    }
    progress(i+1);
  }
  for(const b of run.batches.flatMap(g=>g.retry.blocks)){
    const response=await fetch(ROBINHOOD_RPC,{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_getBlockByNumber",params:[b.number,false]}),signal:AbortSignal.timeout(12000)});
    const {result}=await response.json();
    check(result.hash===b.hash&&Number(result.timestamp)===b.time&&result.number===b.number);
  }
  return run.steps.length;
}
