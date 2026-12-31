import {Address,Asset,hash,Networks,scValToNative,TransactionBuilder,xdr} from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with {type:"json"};
import {check,decode,type Recording} from "./late-check.ts";
import {LIVE,REGISTRY,STOCKS} from "./stocks.ts";
import {codeOf,patiently,read,server} from "./stage.ts";

export type PoolRun=Recording & {posts:{hash:string;price:string;timestamp:number}[]};
const QQQ=STOCKS.find(s=>s.symbol==="QQQ")!;
const hex=(b:Uint8Array)=>Array.from(b,n=>n.toString(16).padStart(2,"0")).join("");
const wasm="e9a95fba1ee85f8fdc922318e3cf08303514596b591e9410362bcece51c9181e";
const labels=["upload","stock","stage","admin","open","initial","oversize","accepted","restore_debt","blocked","repaid","recovered"];
const methods=["","","","set_admin","open","snapshot","draw","draw","repay","draw","repay","draw"];
const amounts=[0,0,0,0,0,0,50000,35000,35000,35000,100,35000];
const unit=10_000_000n;
const collateral=3_611_451_056n;
const startingDebt=1_309_241_800_000n;
const one=10n**18n;
const readEvents=(preimage:string)=>xdr.InvokeHostFunctionSuccessPreImage.fromXDR(preimage,"base64").events.map(e=>({
  contract:e.contractId?Address.contract(e.contractId.value).toString():"",
  topics:e.body.v0.topics.map(t=>scValToNative(t)),data:scValToNative(e.body.v0.data)
}));

export function replayPool(run:PoolRun) {
  check(run.digest===wasm && run.posts.length===2,"code or feed count");
  const v=decode(run,labels);
  const {steps,posts}=run;
  const scene=v[4],borrower=v[2],stock=v[1],{pool,oracle,usd}=scene;
  check(stock===new Asset("QQQ",run.account).contractId(Networks.TESTNET),"test QQQ");
  check(posts.every(p=>/^[a-f0-9]{64}$/.test(p.hash)&&Number.isSafeInteger(p.timestamp)&&BigInt(p.price)>0n)
    && new Set([...posts.map(p=>p.hash),...steps.map(s=>s.hash)]).size===14,"unique transactions");
  check(posts[1].timestamp>posts[0].timestamp && posts[0].timestamp<=steps[4].time &&
    scene.multiplier>0n && scene.checked_at<=BigInt(steps[4].time) &&
    BigInt(steps[4].time)-scene.checked_at<3600n,"price order or count");
  const open=readEvents(steps[4].preimage);
  check(open.some(e=>e.contract===pool && e.topics.join("/")==="supply_collateral/"+stock+"/"+borrower &&
    e.data[0]===collateral),"collateral deposit");
  check(open.some(e=>e.contract===pool && e.topics.join("/")==="borrow/"+usd+"/"+borrower &&
    e.data[0]===startingDebt),"opening loan");
  check(open.some(e=>e.contract===oracle && e.topics.join("/")==="listed/"+stock &&
    e.data.multiplier===scene.multiplier && e.data.price===v[5].per_token),"asset listing");

  const rows=[];
  for(let i=5;i<steps.length;i++){
    const step=steps[i],r=v[i],post=posts[i===11?1:0];
    const age=step.time-post.timestamp;
    const stale=i===9||i===10;
    const action=i===5?0:methods[i]==="repay"?5:4;
    const accepted=i!==6&&i!==9;
    const amount=BigInt(amounts[i])*unit;
    check(Object.keys(scene).every(k=>scene[k]===r.scene[k]) && r.collateral===collateral &&
      r.now===BigInt(step.time) && r.posted===BigInt(post.timestamp) && r.per_share===BigInt(post.price),step.label+" identity");
    check(age>=0 && stale===(age>=300) && r.status===(stale?7:0) &&
      r.per_token===(stale?0n:BigInt(r.per_share)*BigInt(scene.multiplier)/one),step.label+" freshness");
    check(r.accepted===accepted && r.action===action && r.amount===amount,step.label+" outcome");
    if(i===5){
      check(r.balance===startingDebt && r.debt_shares===startingDebt,"initial position");
    }else{
      const prev=v[i-1],delta=!accepted?0n:action===4?amount:-amount;
      const events=readEvents(step.preimage);
      check(BigInt(r.balance)-BigInt(prev.balance)===delta,step.label+" wallet");
      if(!accepted){
        check(r.debt_shares===prev.debt_shares && events.length===0,step.label+" refusal");
      }else{
        const verb=action===4?"borrow":"repay";
        const event=events.find(e=>e.contract===pool && e.topics.join("/")===verb+"/"+usd+"/"+borrower);
        const transfer=action===4?pool+"/"+borrower:borrower+"/"+pool;
        check(events.some(e=>e.contract===usd && e.topics.join("/")==="transfer/"+transfer && e.data.amount===amount) &&
          event?.data[0]===amount && event.data[1]>0n &&
          BigInt(r.debt_shares)-BigInt(prev.debt_shares)===(action===4?event.data[1]:-event.data[1]),step.label+" Blend event");
      }
    }
    // Borrowed principal and debt differ slightly because of accrued interest.
    check(r.debt>=r.balance && BigInt(r.debt)-BigInt(r.balance)<unit,step.label+" accrued debt");
    rows.push({label:step.label,hash:step.hash,time:step.time,age,accepted,action,amount:amounts[i],
      balance:Number(r.balance)/1e7,debt:Number(r.debt)/1e7,debtShares:String(r.debt_shares),price:Number(r.per_token)/1e7});
  }
  return {pool:String(pool),oracle:String(oracle),stock:String(stock),borrower:String(borrower),rows,
    expiry:posts[0].timestamp+300,recovery:steps[11].time-steps[9].time};
}

async function verifyStep(run:PoolRun,i:number,session:ReturnType<typeof replayPool>){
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
  else if(i===1)check(f.type==="hostFunctionTypeCreateContract",s.label);
  else if(i===2){
    if(f.type!=="hostFunctionTypeCreateContractV2")throw Error(s.label);
    const {constructorArgs,executable}=f.createContractV2;
    const parts=scValToNative(constructorArgs[0]);
    const h=deployment.wasm;
    check(executable.type==="contractExecutableWasm" && hex(executable.wasmHash.value)===wasm &&
      parts.stock===session.stock && parts.owner===run.account && parts.signed===LIVE.feed &&
      parts.source===REGISTRY && parts.reference===QQQ.stellar && parts.backstop===deployment.backstop &&
      hex(parts.oracle)===h.splitproof_oracle && hex(parts.pool)===h.blend_pool_v2 && hex(parts.router)===h.feed_router &&
      hex(parts.registry)===h.share_registry && hex(parts.dollar)===h.share_token && hex(parts.feed)===h.demo_feed,"fixture configuration");
  }else{
    if(f.type!=="hostFunctionTypeInvokeContract")throw Error(s.label);
    const call=f.invokeContract;
    check(Address.fromScAddress(call.contractAddress).toString()===(i===3?session.stock:session.borrower) &&
      String(call.functionName)===methods[i] && scValToNative(call.args[0])===(i===3?session.borrower:run.account) &&
      (amounts[i]===0||scValToNative(call.args[1])===BigInt(amounts[i])*unit),s.label+" invocation");
  }
}
export async function verifyPool(run:PoolRun,progress=(_done:number)=>{}){
  const session=replayPool(run);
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
  for(const [i,p] of run.posts.entries()){
    const tx=await patiently(async()=>{
      const r=await server.getTransaction(p.hash);
      if(r.status!=="SUCCESS")throw Error("Signed post unavailable");
      return r;
    });
    const events=tx.events.contractEventsXdr.flat().filter(e=>e.contractId &&
      Address.contract(e.contractId.value).toString()===LIVE.feed &&
      e.body.v0.topics.map(t=>scValToNative(t)).join("/")==="posted/QQQ");
    check(events.length===1 && tx.ledger>run.steps[i===0?3:10].ledger && tx.ledger<run.steps[i===0?4:11].ledger,"feed order");
    const price=scValToNative(events[0].body.v0.data);
    check(price.price===BigInt(p.price)&&Number(price.timestamp)===p.timestamp,"signed price");
    progress(++done);
  }
  return done;
}
