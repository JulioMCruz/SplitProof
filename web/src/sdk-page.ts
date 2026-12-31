import "./depth-page.ts";
import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./workspace.css";
import "./sdk-page.css";
import { SplitProof, type Assessment, type Liquidation, type LiquidationInput, type Request } from "../../sdk/src/index.ts";
import sample from "../../sdk/examples/spy.json" with {type:"json"};

import {exitWindow} from "./exit-window.ts";
import {requiredExit} from "./required-exit.ts";
import later from "../../sdk/examples/spy-later.json" with {type:"json"};
let second = false;
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const field = (id: string) => el(id) as HTMLInputElement;
const set = (id: string, value: string) => { el(id).textContent = value; };
const pressed = (id: string, state: boolean) => button(id).setAttribute("aria-pressed", String(state));
const utc = (t: number) => new Date(t * 1000).toISOString().replace("T"," ").replace(".000Z"," UTC");
const ticker = el("asset") as HTMLSelectElement;
for (const symbol of SplitProof.assets) ticker.add(new Option(symbol, symbol));
ticker.value = "SPY";
let live = false, json = false, revision = 0, scanId = 0;
let result: Assessment | undefined;
let ttl: number | undefined;
const reason: Record<Assessment["reason"], string> = {
  WITHIN_LIMIT: "The request fits the remaining credit.",
  INSUFFICIENT_EXIT_LIQUIDITY: "The request exceeds 90% of net proceeds after existing debt.",
  LTV_LIMIT: "The request exceeds the remaining 70% collateral allowance.",
  NO_ROUTE: "Horizon returned no path for this sale size.",
  ROUTE_UNAVAILABLE: "The route lookup failed. Retry before drawing conclusions.",
  REFERENCE_HOLD: "The reference price or share count needs review.",
  INVALID_REPORT: "The signature, asset or report format could not be verified.",
  EXPIRED: "The observation expired. Request a fresh quote.",
  FUTURE_REPORT: "The report is ahead of your clock. Check the time first.",
  SOURCE_UNAVAILABLE: "The live service did not respond. Retry or choose signed replay.",
};
function input(): LiquidationInput {
  return { asset: ticker.value, collateralUSD: Number(field("size").value) as Request["collateralUSD"],
    slippageBps: parse("slip"), delaySeconds: parse("delay"), depegBps: parse("depeg"), feeUSD:field("fee").value.trim(),
    requestedLoan: field("loan").value.trim(), existingDebt: field("debt").value.trim() };
}
function parse(id:string) {
  const value=field(id).value.trim();
  return /^\d+$/.test(value)?Number(value):NaN;
}
function code() {
  const q = input();
  const lines = ['import { SplitProof } from "@splitproof/sdk";'];
  if (!live) lines.push('import sample from "@splitproof/sdk/' + (second ? "later" : "sample") + '" with { type: "json" };');
  lines.push("", "const result = await SplitProof." + (live ? "liquidate" : "replayLiquidation") + "({",
    "  asset: " + JSON.stringify(q.asset) + ", collateralUSD: " + q.collateralUSD + ",",
    "  requestedLoan: " + JSON.stringify(q.requestedLoan) + ", existingDebt: " + JSON.stringify(q.existingDebt) + ",",
    "  slippageBps: " + q.slippageBps + ", delaySeconds: " + q.delaySeconds + ",",
    "  depegBps: " + q.depegBps + ", feeUSD: " + JSON.stringify(q.feeUSD),
    live ? "});" : "}, sample);", "console.log(result);");
  set("snippet", json && result ? JSON.stringify(result, null, 2) : lines.join("\n"));
  pressed("call", !json); pressed("json", json);
}
function invalidate() {
  revision++;
  window.clearTimeout(ttl);
  result = undefined;
  json = false;
  button("json").disabled = button("download").disabled = true;
  button("run").disabled = false;
  set("source", live ? "Stellar mainnet · live" : "Historical · signed replay");
  set("verdict", "Ready"); el("verdict").dataset.decision = "";
  for (const id of ["quote","limit","available","base-limit","net","gap"]) set(id, "—");
  for (const id of ["verified","reason","timestamp","trace","threshold"]) set(id, "");
  code();
}
function display(r: Liquidation) {
  result = r;
  button("json").disabled = false;
  button("download").disabled = !r.report;
  set("verified", r.verified ? "Signature verified" : "Unverified");
  set("verdict", r.decision); el("verdict").dataset.decision = r.decision;
  set("reason", reason[r.reason]);
  set("quote", r.quotedUSDC ?? "—");
  set("limit", r.maximumCredit ?? "—");
  set("available", r.availableCredit ?? "—");
  set("base-limit",r.baseLimit ?? "—");
  set("net",r.netUSD ?? "—");
  set("gap",r.shortfallUSD ?? "—");
  set("trace","Local scenario · " + r.totalDebt + " USD total debt · Base " + r.baseDecision + " → " + r.decision +
    (r.shortfallUSD === "0.0000000" && r.decision==="REJECT" ? " · Proceeds cover debt but the policy requires a buffer." : ""));
  const target=requiredExit(r);
  set("threshold",!target?"":target==="ltv"?"Reduce debt first. A better exit cannot overcome the 70% LTV limit.":
    target==="zero"?"No sale can cover the loan with a 100% discount.":
    "Minimum quote for this request · "+target.minimum+" USDC"+
    (target.additional==="0.0000000"?"":" · Recheck when the route can return "+target.additional+" USDC more."));
  const clock = () => {
    const remaining = (r.expiresAt ?? 0) - r.scenario.delaySeconds - Math.floor(Date.now()/1000);
    set("timestamp", r.observedAt ? r.asset + " · " + utc(r.observedAt) +
      (!live ? " · Historical only" : remaining > 0 ? " · " + remaining + "s to start" : " · Expired at execution") : "");
    if (live && r.expiresAt && remaining <= 0 && r.reason !== "EXPIRED") {
      window.clearTimeout(ttl);
      void run(r.report);
    }
  };
  if (live && r.expiresAt && r.reason !== "EXPIRED") ttl = window.setInterval(clock, 1000);
  clock(); code();
}
async function run(saved?: unknown) {
  invalidate();
  const id = revision;
  button("run").disabled = true;
  set("verdict", "Checking…");
  try {
    const r = live ? await SplitProof.liquidate(input(), saved) : await SplitProof.replayLiquidation(input(), second ? later : sample);
    if (id === revision) display(r);
  } catch {
    if (id !== revision) return;
    set("verdict", "Check amounts");
    set("reason", "Use a positive loan, nonnegative debt and fees, whole bps up to 10,000 and a delay of 0–86,400 seconds.");
  } finally { if (id === revision) button("run").disabled = false; }
}
function resetScan() {
  scanId++;
  el("pools").replaceChildren();
  button("scan").disabled = false;
  set("scan-status", "Check " + ticker.value + " against the reserves and oracles of Blend Fixed v2.1 and BLNT Fixed V3.");
}
el("request").oninput = invalidate;
ticker.onchange = resetScan;
el("request").onsubmit = event => { event.preventDefault(); void run(); };
for (const id of ["replay","live"]) button(id).onclick = () => {
  second = false;
  stress("0","0");
  live = id === "live";
  pressed("live", live); pressed("replay", !live);
  ticker.disabled = !live;
  if (!live) ticker.value = "SPY";
  set("run", live ? "Run live check" : "Run replay");
  set("mode-note", live ? "Select a ticker and run a fresh check. Only the ticker leaves your browser." :
    "Replay the signed SPY observation used for the 19 testnet receipts. No wallet required.");
  resetScan(); invalidate();
  if (!live) void run();
};
function stress(bps:string,delay:string){
  field("slip").value=bps; field("delay").value=delay;
  field("depeg").value=field("fee").value="0";
}
for(const b of document.querySelectorAll<HTMLButtonElement>("[data-shock]")) b.onclick=()=>{
  live=false; second=true; ticker.disabled=true; ticker.value="SPY";
  pressed("live",false); pressed("replay",true);
  set("run","Run replay");
  set("mode-note","Second signed SPY quote · Dec 31, 15:10 UTC. Select Signed replay for the original.");
  field("loan").value="4"; field("debt").value="0";field("size").value="50";
  stress(b.dataset.shock!,b.dataset.shock==="0"?"60":"0");
  resetScan(); void run();
};
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-loan]")) b.onclick = () => {
  stress("0","0");
  field("loan").value = b.dataset.loan!;
  field("debt").value = b.dataset.loan === "1" ? "4" : "0";
  field("size").value = "50";
  void run();
};
for (const id of ["call","json"]) button(id).onclick = () => { json = id === "json"; code(); };
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-copy]")) b.onclick = async () => {
  const target = el(b.dataset.copy!);
  try { await navigator.clipboard.writeText(target.textContent!); b.textContent = "Copied"; }
  catch {
    const range = document.createRange(); range.selectNodeContents(target);
    const selection = getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
    b.textContent = "Text selected";
  }
  window.setTimeout(() => b.textContent = "Copy", 1750);
};
button("download").onclick = () => {
  if (!result?.report) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(result.report,null,2)], {type:"application/json"}));
  a.download = result.asset + "-" + result.observedAt + ".json";
  a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
button("scan").onclick = async () => {
  resetScan();
  const id = scanId;
  button("scan").disabled = true;
  set("scan-status","Checking reserves and oracle coverage…");
  try {
    const screen = await SplitProof.coverage();
    if (id !== scanId) return;
    const row = screen.rows.find(s => s.symbol === ticker.value)!;
    set("scan-status", row.symbol + " · Signed snapshot · " + utc(screen.started));
    for (const pool of screen.pools) {
      const line = document.createElement("p"), link = document.createElement("a");
      link.href = "https://stellar.expert/explorer/public/contract/" + pool.id;
      link.textContent = pool.id.slice(0,6) + "…" + pool.id.slice(-5);
      const answer = row.feeds.find(f => f.id === pool.oracle)?.state;
      const price = answer === "104" ? "no quote (#104)" : answer === "returned" ? "quote returned" : answer ?? "unavailable";
      line.append(link, " · Ledger " + pool.ledger + " · " + (pool.reserves.includes(row.id) ? "Listed" : "Unlisted") + " · " + price);
      el("pools").append(line);
    }
  } catch { if (id === scanId) set("scan-status", "Unable to verify a current pool screen. Retry the check."); }
  finally { if (id === scanId) button("scan").disabled = false; }
};
void run();

async function compare(){
  const {adverseWasm,replayPolicy,verifyPolicy}=await import("./policy-receipts.ts");
  const run=await fetch("./pool-adverse.json").then(res=>res.json());
  if(run.digest!==adverseWasm)throw Error();
  const {rows}=await replayPolicy(run);
  const report=run.rounds[1].report;
  const fragment=document.createDocumentFragment();
  for(const i of [8,9,10,13]){
    const row=rows[i-3];
    const result=await SplitProof.replayLiquidation({
      asset:"SPY",collateralUSD:50,requestedLoan:row.amount.toFixed(7),
      existingDebt:row.before.toFixed(7),slippageBps:row.bps,
      delaySeconds:run.steps[i].time-report.issuedAt
    },report);
    const outcome=row.result==="Lent"?"PASS":row.result==="Expired"?"HOLD":"REJECT";
    if(outcome!==result.decision || (i===13 ? result.reason!=="EXPIRED" : result.maximumCredit!==row.limit.toFixed(7))) throw Error();
    const a=document.createElement("a");
    a.href="https://stellar.expert/explorer/testnet/tx/"+row.hash;
    a.target="_blank";a.rel="noreferrer";
    const label=document.createElement("span"),value=document.createElement("strong");
    label.textContent=i===13?"Expired at +"+row.age+"s":i===10?"Second borrower · +1 tUSD":row.bps/100+"% slip · cap "+result.maximumCredit;
    value.textContent=outcome+" / "+row.result+" ↗";
    a.append(label,value);fragment.append(a);
  }
  el("cases").replaceChildren(fragment);
  set("audit-label","Request "+rows[6].amount.toFixed(7)+" tUSD · Quote "+report.sales[1].out+" USDC. SDK and recorded pool decisions agree in all four cases. Signatures checked locally.");
  button("audit").disabled=false;
  button("audit").onclick=async()=>{
    button("audit").disabled=true;
    set("audit-label","Reading Stellar testnet…");
    try{
      const count=await verifyPolicy(run,n=>set("audit-label","Checked "+n+" of 19 transactions…"));
      set("audit-label",count+" transactions verified on Stellar testnet. SDK and pool agree in all four cases.");
    }catch{set("audit-label","Could not confirm all 19 transactions. Retry or inspect each receipt.")}
    finally{button("audit").disabled=false}
  };
}
void compare().catch(()=>set("audit-label","Unable to verify this recording. Check the receipts before using the example."));

async function study(){
  const res=await fetch("./observations/spy.ndjson");
  if(!res.ok)throw Error();
  const text=await res.text();
  const buttons=document.querySelectorAll<HTMLButtonElement>("[data-wait]");
  function render(seconds:15|30|60){
    const {pairs,lost,gained}=exitWindow(text,seconds);
    for(const b of buttons)b.setAttribute("aria-pressed",String(b.dataset.wait===String(seconds)));
    set("window-result",(lost.length+gained.length)+" of 40 decisions changed after "+seconds+"s");
    set("directions",lost.length+" passed then failed · "+gained.length+" failed then passed · "+(40-lost.length-gained.length)+" unchanged");
    el("timeline").replaceChildren(...pairs.map(p=>{
      const bar=document.createElement("span");
      bar.dataset.state=p.before===p.after?"unchanged":p.after?"gained":"lost";
      return bar;
    }));
    const ex=lost[0];
    set("example",ex?new Date(ex.start).toISOString().slice(11,19)+" UTC · The quote fell from "+ex.from+" to "+ex.to+" USDC. The limit fell from "+ex.first+" to "+ex.second+" USD.":"");
  }
  render(30);
  for(const b of buttons)b.onclick=()=>render(Number(b.dataset.wait) as 15|30|60);
}
void study().catch(()=>set("window-result","Could not reproduce the window. Check the recorded observations."));


// Keep a fit on the same signed observation. Any manual edit invalidates
// the displayed decision and any pending fetch.
type Pair = Awaited<ReturnType<typeof SplitProof.compareExits>>;
let pairState: Pair | undefined;
let pairTicket = 0;
let pairExpiry: number | undefined;
function clearPair(message: string) {
  ++pairTicket;
  window.clearTimeout(pairExpiry);
  pairState = undefined;
  for (const id of ["pair-fit","pair-save"]) button(id).disabled=true;
  for (const id of ["separate","joint-result"]) {
    set(id,"—");
    delete el(id).dataset.ok;
  }
  for (const id of ["pair-source","twice","combined","pair-note"]) set(id,"");
  for (const id of ["naive","actual"]) el(id).style.width="0";
  set("joint-trace",message);
}
async function showPair(live: boolean, prior?: Pair) {
  clearPair("Checking signed quotes…");
  const ticket = pairTicket;
  const input = {asset:"SPY",loanA:field("pair-a").value.trim(),loanB:field("pair-b").value.trim(),slippageBps:500,delaySeconds:0};
  try {
    const r = live ? await SplitProof.compareExits(input,prior?.report) : await SplitProof.replayExits(input,sample);
    if (ticket !== pairTicket) return;
    pairState=r;
    const c=r.comparison;
    set("pair-source",(live?"Live":"Replay")+" · "+(r.report && r.verified?"Signature verified · "+utc(r.report.completed):"Unverified"));
    button("pair-save").disabled=!r.verified || !r.report;
    set("joint-result",r.decision);
    if (!c) {
      set("joint-trace","Hold credit · "+r.reason.replaceAll("_"," ").toLowerCase());
      return;
    }
    if (live && r.expiresAt) {
      const expire=()=>{
        if (ticket!==pairTicket) return;
        clearPair("Expired · Check live SPY again");
        set("joint-result","HOLD");
      };
      const ms=r.expiresAt*1000-Date.now();
      if(ms<=0)return expire();
      pairExpiry=window.setTimeout(expire,ms);
    }
    set("separate",c.splitDecisions.join(" + "));
    el("separate").dataset.ok=String(c.splitDecisions.every(v=>v==="PASS"));
    el("joint-result").dataset.ok=String(r.decision==="PASS");
    const max=Math.max(Number(c.naiveUSDC), Number(c.combinedUSDC));
    el("naive").style.width=100*Number(c.naiveUSDC)/max+"%";
    el("actual").style.width=100*Number(c.combinedUSDC)/max+"%";
    set("twice","2 × "+c.singleUSDC+" = "+c.naiveUSDC+" USDC · Assumes the same depth twice");
    set("combined",c.combinedLot+" SPY → "+c.combinedUSDC+" USDC · One sale");
    set("joint-trace","Shared limit $"+c.sharedLimit+" · $"+c.remainingForB+" left for B");
    set("pair-note","$"+c.quotedGapUSD+" uncovered at quoted output before stress · Individual limit $"+c.singleLimit+" · Quotes "+c.routeSkewSeconds+"s apart · Indicative only, no trade.");
    button("pair-fit").disabled=Number(c.remainingForB)<=0 || r.loanB===c.remainingForB;
  } catch {
    if (ticket===pairTicket) clearPair("Check amounts or retry the signed replay.");
  }
}
button("pair-run").onclick=()=>showPair(false);
button("pair-live").onclick=()=>showPair(true);
for(const id of ["pair-a","pair-b"])field(id).oninput=()=>clearPair("Choose signed replay or a live check.");
button("pair-fit").onclick=()=>{
  if(!pairState?.comparison)return;
  field("pair-b").value=pairState.comparison.remainingForB;
  void showPair(pairState.mode==="live",pairState);
};
button("pair-save").onclick=()=>{
  if(!pairState?.report || !pairState.verified)return;
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(pairState.report,null,2)],{type:"application/json"}));
  a.download="splitproof-spy-"+pairState.report.completed+".json";
  a.click();
  window.setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
void showPair(false);

async function jointRecording(){
  const {replayJoint,verifyJoint}=await import("./joint-receipts.ts");
  const run=await fetch("./pool-joint.json").then(r=>r.json());
  const {rows,comparison:c,residual}=await replayJoint(run);
  const [duplicate,first,second,over,fit,expired,recovered]=rows;
  const fixed=(n:bigint)=>(Number(n)/1e7).toFixed(7);
  const elapsed=(i:number)=>run.steps[i].time-run.rounds[1].report.started;
  set("joint-cap",fixed(fit.limit));
  el("a-share").style.width=100*Number(fit.before)/Number(fit.limit)+"%";
  set("joint-split","A owes "+fixed(fit.before)+" · B gets "+fixed(fit.amount));
  set("joint-route",c.lot+" SPY → "+c.singleUSDC+" USDC. Double the tokens → "+c.combinedUSDC+" USDC. The limit retains 90% after 5% simulated slippage.");
  set("joint-rounding","A’s debt rounded up by 0.0000001 tUSD. B’s last request explicitly allowed a smaller loan. The pool closed again in the same transaction.");
  const receipt=(target:string,index:number,what:string,outcome:string,paid?:boolean)=>{
    const a=document.createElement("a");
    a.href="https://stellar.expert/explorer/testnet/tx/"+run.steps[index].hash;
    a.className="joint-link";
    a.target="_blank";a.rel="noreferrer";
    if(paid!==undefined)a.dataset.paid=String(paid);
    const b=document.createElement("strong");
    b.textContent=outcome+" ↗";
    a.append(what,b);
    el(target).append(a);
  };
  const label=(row:typeof fit)=>row.result==="Lent"?"LENT":"REJECT";
  for(const [i,row] of [first,second,over,fit].entries()){
    receipt("joint-cases",7+i,["A requests","B requests","B tries one unit over","B accepts up to"][i]+" · "+fixed(row.requested),
      label(row)+(i===3?" "+fixed(fit.amount):""),row.result==="Lent");
  }
  receipt("joint-later",6,"Repeated witness · +"+duplicate.age+"s","NO QUORUM");
  receipt("joint-later",12,"Expired quote · +"+expired.age+"s","HOLD");
  receipt("joint-later",13,"B returns principal · +"+elapsed(13)+"s","REPAID");
  receipt("joint-later",14,"A returns principal · +"+elapsed(14)+"s","REPAID");
  receipt("joint-later",15,"Fresh signatures · +"+elapsed(15)+"s","LENT "+fixed(recovered.amount));
  receipt("joint-later",16,"B returns principal · "+fixed(residual)+" tUSD debt left","REPAID");
  receipt("joint-later",17,"Direct borrowing and flash loan checks","CLOSED");
  set("joint-status","Signatures and SDK replay checked locally. Verify ledger inclusion without a wallet.");
  const verify=button("joint-check");
  verify.disabled=false;
  verify.onclick=async()=>{
    verify.disabled=true;
    set("joint-status","Reading the testnet pool and deployed code…");
    try{
      const n=await verifyJoint(run,i=>set("joint-status","Checked "+i+" of 18 transactions…"));
      set("joint-status",n+" transactions verified on Stellar testnet. Both accounts and the shared limit match.");
    }catch{
      set("joint-status","Ledger check incomplete. Retry or open the individual receipts.");
    }finally{verify.disabled=false}
  };
}
void jointRecording().catch(()=>set("joint-status","Recording unavailable or inconsistent. Check the receipts."));
