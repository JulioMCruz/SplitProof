import {Address,scValToNative,xdr} from "@stellar/stellar-sdk";
import {check} from "./late-check.ts";
import {type PolicyRun,ledgerCall,readEvents,verifyDeployment} from "./policy-receipts.ts";
import {authentic} from "./verify-report.ts";
import pin from "./report-key.json" with {type:"json"};
import {jointTick} from "./joint-tick.ts";
import {SplitProof} from "../../sdk/src/index.ts";
import {decimal} from "./exit-model.ts";

export type JointRun=PolicyRun & {peer:string};
export const jointWasm="5cb5cd7af5b660f15065a6f249cff63cfe552cd99e3ae25a850721af1e7f7c39";
const labels="upload stage open invite join closed duplicate first second over fit locked expired repay_b repay_a recovered return final".split(" ");
const methods="- - open invite join probe joint_draw joint_draw joint_draw joint_draw joint_draw probe joint_draw repay repay joint_draw repay probe".split(" ");
const results=new Map([[6,"NoQuorum"],[7,"Lent"],[8,"SharedLimit"],[9,"SharedLimit"],[10,"Lent"],[12,"Expired"],[15,"Lent"]]);
const source=(run:JointRun,i:number)=>[4,8,9,10,12,13,15,16].includes(i)?run.peer:run.account;
const bytes=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const hex=(b:Uint8Array)=>Array.from(b,n=>n.toString(16).padStart(2,"0")).join("");
const rateScale=1_000_000_000_000n;
const loan=35_000_000n;
const debt=(n:bigint,r:bigint)=>(n*r+rateScale-1n)/rateScale;
function room(cap:bigint,shares:bigint,rate:bigint){
 const free=cap*rateScale/rate-shares;
 return free>0n?free*rate/rateScale:0n;
}
function cap(raw:bigint,ltv:bigint){
 const stressed=raw*9500n/10000n*9n/10n;
 return stressed<ltv?stressed:ltv;
}
const which=(i:number)=>i<6?0:i<15?1:2;
export async function replayJoint(run:JointRun){
 const {account,peer,keys,rounds,steps}=run;
 check(run.network==="testnet"&&run.digest===jointWasm&&account!==peer&&
   [account,peer].every(s=>/^G[A-Z2-7]{55}$/.test(s)),"two accounts");
 check(steps.length===labels.length&&new Set(steps.map(s=>s.hash)).size===steps.length,"step count");
 check(keys.length===2&&keys[0]!==keys[1]&&keys.every(k=>/^[a-f0-9]{64}$/.test(k))&&rounds.length===3,"witnesses");
 const vals=steps.map((s,i)=>{
   check(s.label===labels[i]&&/^[a-f0-9]{64}$/.test(s.hash)&&
     (!i||s.ledger>steps[i-1].ledger&&s.time>steps[i-1].time),"step "+i);
   return scValToNative(xdr.InvokeHostFunctionSuccessPreImage.fromXDR(s.preimage,"base64").returnValue);
 });
 const borrower=String(vals[1]),{pool,oracle,stock,usd,quote}=vals[2];
 const pub=await crypto.subtle.importKey("spki",bytes(pin.spki),"Ed25519",false,["verify"]);
 const witnesses=await Promise.all(keys.map(k=>crypto.subtle.importKey("raw",
   Uint8Array.from(k.match(/../g)!,x=>parseInt(x,16)),"Ed25519",false,["verify"])));
 const ticks=await Promise.all(rounds.map(async({report,proof,votes},j)=>{
    check(await authentic(report),"publisher signature");
    const tick=await jointTick(report);
    check(await crypto.subtle.verify("Ed25519",pub,bytes(proof),tick.bytes),"opening quote");
    check(votes.map(v=>v.slot).join(",")===(j?"0,1,2":"0")&&votes[0].sig===proof,"quorum");
    const bound=Uint8Array.from([...tick.msg,...new Address(borrower).toScVal().toXDR()]);
    for(const v of votes.slice(1))check(await crypto.subtle.verify("Ed25519",witnesses[v.slot-1],bytes(v.sig),bound),"joint vote");
    const age=steps[[2,6,15][j]].time-report.started;
    check(age>=0&&age<60&&(!j||report.started>rounds[j-1].report.started),"round clock");
    return tick;
 }));
 const matches=(q:typeof quote,j:number)=>["at","time","share","bid","count","qty","out"].every((k,n)=>q[k]===ticks[j].fields[n])&&hex(q.digest)===hex(ticks[j].hash);
 check(hex(vals[0])===run.digest&&matches(quote,0),"opening");
 for(const i of [2,4]){
    const events=readEvents(steps[i].preimage);
    check(events.some(e=>e.contract===pool&&e.topics.join("/")==="supply_collateral/"+stock+"/"+source(run,i)&&e.data[0]===800000n),"collateral "+i);
    if(i===2)check(events.some(e=>e.contract===oracle&&e.topics.join("/")==="listed/"+stock&&e.data.multiplier===quote.count&&e.data.price===BigInt(quote.share)*BigInt(quote.count)/10n**18n),"oracle");
 }
 const rows=[];
 const requests=new Map<number,bigint>();
 const debtShares=new Map([[account,0n],[peer,0n]]);
 for(let i=5;i<steps.length;i++){
    const s=steps[i],label=s.label,user=source(run,i),r=vals[i];
    const events=readEvents(s.preimage);
    if(methods[i]==="probe"){
       check(r.join(",")==="1206,1206,1206,1204"&&events.length===0,label);
       continue;
    }
    const draw=methods[i]==="joint_draw";
    const result=draw?results.get(i):"Repaid";
    const t=ticks[which(i)],q=rounds[which(i)].report;
    const age=s.time-q.started;
    const individual=cap(t.fields[6],350000000n),limit=cap(t.extra[3],700000000n);
    const requested=i===9?BigInt(vals[8].available)+1n:i===12?1n:i===13?BigInt(vals[10].draw.amount):loan;
    requests.set(i,requested);
    if(draw){
       const d=r.draw;
       const {shares,rate,user_shares:own}=r as {shares:bigint;rate:bigint;user_shares:bigint};
       const poolRoom=room(limit,shares,rate),ownRoom=room(individual,own,rate);
       const available=poolRoom<ownRoom?poolRoom:ownRoom;
       check(shares===debtShares.get(account)!+debtShares.get(peer)!&&own===debtShares.get(user)&&rate>=rateScale,label+" positions");
       check(d.before===debt(shares,rate)&&d.limit===limit&&r.individual===individual&&r.available===available&&
        d.amount===(i===10?available:requested)&&r.requested===requested&&d.user===user&&d.result===result&&
        d.status===4&&d.at===t.fields[0]&&hex(r.digest)===hex(t.hash),label+" decision");
       check(age>=0&&(age>=60)===(i===12)&&q.ref!==null&&s.time-q.ref.at<300,label+" expiry");
       check(result==="Lent"?d.amount>0n&&d.amount<=available&&d.after>=d.before+d.amount&&d.after<=limit:
         events.length===0&&d.after===d.before,label+" exposure");
       if(i===8||i===9)check(requested<=ownRoom&&requested>poolRoom&&shares>0n,label+" shared only");
       if(i===10)check(available>0n&&available<requested&&available===poolRoom,"partial fill");
       rows.push({label,hash:s.hash,requested,amount:BigInt(d.amount),result:String(result),age,
         before:BigInt(d.before),after:BigInt(d.after),available,individual,limit,rate,shares});
    }
    if(!draw||result==="Lent"){
       const amount=draw?r.draw.amount:requested;
       const transfer=draw?pool+"/"+user:user+"/"+pool;
       const action=events.find(e=>e.contract===pool&&e.topics.join("/")===(draw?"borrow":"repay")+"/"+usd+"/"+user);
       check(events.length===(draw?4:2)&&action?.data[0]===amount&&action?.data[1]>0n&&events.some(e=>
         e.contract===usd&&e.topics.join("/")==="transfer/"+transfer&&e.data.amount===amount),label+" transfer");
       if(draw)check([0,3].every(j=>events[j].contract===pool&&events[j].topics.join("/")==="set_status/"+borrower&&events[j].data===(j?4:0)),label+" gate");
       debtShares.set(user,debtShares.get(user)!+(draw?1n:-1n)*BigInt(action!.data[1]));
       const total=debtShares.get(peer)!+debtShares.get(account)!;
       check(debtShares.get(user)!>=0n&&(draw?debt(total,r.rate)===r.draw.after:r>=total&&r<=total+10n),label+" shares");
    }
 }
 const [duplicate,first,second,over,fit,expired,recovered]=rows;
 check(first.before===0n&&first.after===loan&&second.before>=first.after&&
    over.requested===over.available+1n&&over.requested===fit.amount+1n&&fit.after===fit.limit&&
    recovered.before<10n&&duplicate.after===0n&&expired.age>=60,"boundary");
 const quoteReport=rounds[1].report;
 const sdk=await SplitProof.replayExits({asset:"SPY",loanA:decimal(loan),loanB:decimal(loan),slippageBps:500,delaySeconds:0},quoteReport);
 check(sdk.decision==="REJECT"&&sdk.reason==="SHARED_LIMIT"&&sdk.comparison?.splitDecisions.join()==="PASS,PASS"&&
   sdk.comparison.sharedLimit===decimal(fit.limit)&&sdk.comparison.singleLimit===decimal(first.individual),"SDK");
 // Principal alone is insufficient. Use the outstanding debt read by Blend.
 for(const row of [second,over,fit]){
   const replay=await SplitProof.replayExits({asset:"SPY",loanA:decimal(row.before),loanB:decimal(row.amount),slippageBps:500,delaySeconds:0},quoteReport);
   check(replay.decision===(row.result==="Lent"?"PASS":"REJECT"),row.label+" adjusted SDK");
 }
 return {pool:String(pool),oracle:String(oracle),borrower,rows,requests,ticks,matches,comparison:sdk.comparison!,residual:BigInt(vals[16])};
}

export async function verifyJoint(run:JointRun,progress=(_done:number)=>{}){
 const session=await replayJoint(run);
 await verifyDeployment(run,session);
 let done=0;
 const step=async(i:number)=>{
    const user=source(run,i);
    const call=await ledgerCall(run,i,user);
    if(call){
       const j=which(i),record=run.rounds[j],t=session.ticks[j];
       const args=call.args.map(x=>scValToNative(x));
       check(Address.fromScAddress(call.contractAddress).toString()===session.borrower&&
         String(call.functionName)===methods[i],labels[i]+" invocation");
       if(methods[i]!=="probe")check(args[0]===user,labels[i]+" actor");
       if(i===2)check(session.matches(args[1],0)&&hex(args[2])===hex(bytes(record.proof)),"open");
       if(i===3)check(args[1]===run.peer,"invited peer");
       if(methods[i]==="repay")check(args[1]===false&&args[2]===session.requests.get(i),"repayment");
       if(methods[i]==="joint_draw"){
          const [account,amount,fit,p,sigs]=args;
          check(account===user&&amount===session.requests.get(i)&&fit===(i===10)&&session.matches(p.single,j)&&
             [p.first_at,p.both_at,p.qty,p.out].every((v,n)=>v===t.extra[n]),labels[i]+" signed lots");
          const votes=record.votes;
          check(sigs.length===3&&(i===6?[votes[0],votes[1],votes[1]]:votes).every((v,k)=>
             sigs[k].slot===v.slot&&hex(sigs[k].sig)===hex(bytes(v.sig))),labels[i]+" witness votes");
       }
    }
    progress(++done);
 };
 for(let i=0;i<labels.length;i+=3)await Promise.all([step(i),step(i+1),step(i+2)]);
 return done;
}
