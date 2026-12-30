import "./pool-widget.ts";
import { showCase } from "./curator.ts";
import type { PoolQuote } from "./pool-widget.ts";
import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./operators.css";
import "./workspace.css";
import "./monitor-flow.css";
import { events, restoreLog, updateLog, validThrough } from "./monitor.ts";
import sample from "./market-snapshot.json";
import borrowers from "./market-positions.json" with {type:"json"};
import balances from "./stellar-market.json" with {type:"json"};
import {readPositions} from "./positions.ts";
import { adjusted, debt, demand, usd } from "./demand.ts";
import { exitStatus, factor, live, POLL_SECONDS, replay, type Reading } from "./watch.ts";

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function piece(tag: string, text: string, cls = "") {
  const part = document.createElement(tag);
  part.className = cls;
  part.textContent = text;
  return part;
}
const stamp = (seconds: number) => new Date(seconds * 1000).toISOString().replace("T"," ").slice(0,19) + " UTC";
const json = (data: unknown) => URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
const search = el<HTMLInputElement>("search");
const filter = el<HTMLInputElement>("attention");
const button = el<HTMLButtonElement>("scan");
const save = el<HTMLButtonElement>("export");
const title = document.title;
let auto = true;
let rows: Reading[] = [];
let at = "";
let timer: number | undefined;
let expanded = false;
let showMore = false;

const logKey = "splitproof-monitor-v1";
function label(row: Pick<Reading,"level"|"source"|"registry">) {
  if (row.level === "review" && row.source !== row.registry) return "Mismatch";
  return {match:"Matched",review:"Review",upcoming:"Upcoming",check:"Unverified"}[row.level];
}
const utc = (ms: number) => new Date(ms).toISOString().replace("T"," ").slice(0,19);
const logSelect = el<HTMLSelectElement>("log-symbol");
const logMore = el<HTMLButtonElement>("more-alerts");
const logDownload = el<HTMLButtonElement>("log-download");
let historyExpanded = false;
let log = restoreLog(null);
try { log = restoreLog(sessionStorage.getItem(logKey)); } catch { /* This tab can run in memory. */ }

function download(data:unknown, name:string) {
  const a = document.createElement("a");
  a.download = name + ".json";
  a.href = json(data);
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function renderLog() {
  const symbol = logSelect.value;
  const history = log.history.filter(a => !symbol || a.symbol === symbol);
  const active = log.open.filter(a => !symbol || a.symbol === symbol);
  el("log-count").textContent = active.length + " open · " + history.length + " changes";
  logDownload.disabled = !log.history.length;
  logMore.hidden = history.length <= 5;
  logMore.textContent = historyExpanded ? "Show fewer" : "Show all " + history.length + " changes";
  logMore.setAttribute("aria-expanded",String(historyExpanded));
  el("empty-log").hidden = !!history.length;
  el("empty-log").textContent = symbol ? "No recent changes for this asset." : "No alerts recorded in this tab.";
  const list = el("alert-history");
  list.replaceChildren();
  for (const row of history.slice(0,historyExpanded ? undefined : 5)) {
    const line = piece("li","");
    line.dataset.level = row.level;
    const elapsed = row.observed - row.first;
    const resolved = row.level === "match";
    const message = resolved && elapsed >= 0
      ? "Matched after " + Math.round(elapsed / 1000) + "s since first alert."
      : row.reason;
    line.append(piece("time",utc(row.observed)), piece("b",row.symbol),
      piece("strong",resolved ? "Cleared" : label(row),"signal-label"),
      piece("span",row.source + " / " + row.registry,"log-values"),piece("span",message));
    list.append(line);
  }
}

function refreshLog() {
  const selected = logSelect.value;
  const symbols = new Set([...log.history,...log.open].map(a => a.symbol));
  if (selected) symbols.add(selected);
  const options = [...symbols].sort().map(s => new Option(s,s));
  logSelect.replaceChildren(new Option("All assets",""),...options);
  logSelect.value = selected;
  renderLog();
}
logSelect.onchange = () => { historyExpanded=false; renderLog(); };
logMore.onclick = () => { historyExpanded=!historyExpanded; renderLog(); };
logDownload.onclick = () => download({mode:"browser observations", ...log},"splitproof-alerts");
refreshLog();

const tbody = el("readings-body");
const more = el<HTMLButtonElement>("more-readings");
const openRows = new Set<string>();
let stale = false;
function render() {
  const find = search.value.trim().toUpperCase();
  const matches = rows.filter(r => r.symbol.includes(find) && (!filter.checked || r.level !== "match"));
  const focusOnQuote = document.activeElement instanceof HTMLElement && document.activeElement.classList.contains("review-asset");
  const focused = document.activeElement instanceof HTMLElement && tbody.contains(document.activeElement)
    ? document.activeElement.dataset.symbol : undefined;
  const compact = !expanded && !find && !filter.checked;
  const limit = compact ? Math.max(6, matches.filter(r => r.level !== "match").length) : matches.length;
  const visible = matches.slice(0,limit);
  // A changed ranking must not eject the operator from an open reading.
  for (const row of matches.slice(limit)) {
    if (openRows.has(row.symbol) || focused === row.symbol) visible.push(row);
  }
  el("count").textContent = rows.length ? visible.length + " of " + matches.length : "";
  el("readings").hidden = !matches.length;
  el("no-results").hidden = !!matches.length;
  el("no-results").textContent = !rows.length ? "No verified reading available."
    : filter.checked ? "No alerts match this filter." : "No token matches this search.";
  const moreFocused = document.activeElement === more;
  more.hidden = !!find || filter.checked || matches.length <= 6 || (compact && visible.length === matches.length);
  more.textContent = expanded ? "Show fewer" : "Show all " + matches.length + " assets";
  more.setAttribute("aria-expanded",String(expanded));
  tbody.replaceChildren();
  let restore: HTMLButtonElement | undefined;
  for (const row of visible) {
    const line = document.createElement("tr");
    line.className = "asset-row";
    line.dataset.level = stale ? "check" : row.level;
    const key = document.createElement("th");
    key.scope = "row";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.dataset.symbol = row.symbol;
    toggle.textContent = row.symbol;
    if (focused === row.symbol) restore = toggle;
    const details = document.createElement("tr");
    details.className = "asset-detail";
    details.id = "asset-" + row.symbol;
    details.hidden = !openRows.has(row.symbol);
    toggle.setAttribute("aria-controls",details.id);
    toggle.setAttribute("aria-expanded",String(!details.hidden));
    toggle.onclick = () => {
      details.hidden = !details.hidden;
      if (details.hidden) openRows.delete(row.symbol);
      else openRows.add(row.symbol);
      toggle.setAttribute("aria-expanded",String(!details.hidden));
    };
    key.append(toggle);
    const state = piece("td",stale ? "Last known" : label(row),"signal-label");
    const when = row.checkedAt ? utc(row.checkedAt * 1000) : "Unknown";
    line.append(key,piece("td",row.source),piece("td",row.registry),piece("td",when),state);
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.append(piece("p",(stale ? "Previous reading · " : "") + row.reason));
    const alert = log.open.find(item => item.symbol === row.symbol);
    if (alert) cell.append(piece("p","First observed " + utc(alert.first) + " UTC"));
    if (row.sourceChange || row.registryChange) {
      for (const [name, plan] of [["Source", row.sourceChange], ["Registry", row.registryChange]] as const) {
        cell.append(piece("p",name + (plan ? " · Next count " + plan.next + " at " + stamp(plan.effectiveAt)
          : " · No valid upcoming change")));
      }
    }
    const review = document.createElement("button");
    review.textContent="Check "+row.symbol+" capacity →";
    review.className="review-asset";
    review.type="button";
    review.dataset.symbol=row.symbol;
    review.onclick=()=> {
      document.querySelector<PoolQuote>("splitproof-quote")!.selectAsset(row.symbol);
      el("qqq").scrollIntoView();
    };
    if (focused === row.symbol && focusOnQuote) restore=review;
    cell.append(review);
    details.append(cell);
    tbody.append(line,details);
  }
  if (focused || (moreFocused && more.hidden)) {
    const target = restore ?? search;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
  }
}
more.onclick = () => { expanded=!expanded; render(); };

function alarm(message: string) {
  if (el("changes").textContent !== message) el("changes").textContent = message;
  document.title = message ? "⚠ " + title : title;
}

let expiryTimer: number | undefined;
let expires = 0;
function expire() {
  if (!at || stale || Date.now() < expires) return;
  stale = true;
  save.disabled = true;
  el("notice").textContent = "Last known counts · " + stamp(Date.parse(at)/1000);
  alarm("Snapshot expired. Refresh both sources before relying on the result.");
  render();
}
document.addEventListener("visibilitychange",expire);
async function check() {
  if (button.disabled) return;
  clearTimeout(timer);
  button.disabled = save.disabled = true;
  el("list").setAttribute("aria-busy","true");
  el("notice").textContent = "Comparing 47 tokens with the testnet registry…";
  try {
    rows = await live();
    stale = false;
    at = new Date().toISOString();
    clearTimeout(expiryTimer);
    expires = validThrough(rows, Date.parse(at));
    expiryTimer = window.setTimeout(expire, Math.max(0,expires - Date.now()));
    log = updateLog(log,rows,Date.parse(at));
    try { sessionStorage.setItem(logKey,JSON.stringify(log)); } catch { /* Continue in memory. */ }
    refreshLog();
    const alerts = rows.filter(r => r.level !== "match");
    el("notice").textContent = `${rows.length - alerts.length} of ${rows.length} counts match · Checked ${stamp(Date.parse(at) / 1000)}`;
    alarm(alerts.length ? `${alerts.length} to review · ${alerts.map(r => r.symbol).join(", ")}` : "");
    save.disabled = false;
  } catch {
    stale = true;
    el("notice").textContent = at ? "Last known counts · " + stamp(Date.parse(at)/1000) : "Check failed. Try again.";
    alarm("Unverified · One or both sources did not answer completely.");
  } finally {
    render();
    el("list").setAttribute("aria-busy","false");
    button.disabled = false;
    if (auto) timer = window.setTimeout(check, POLL_SECONDS * 1000);
  }
}
button.addEventListener("click", check);
el("toggle").addEventListener("click", () => {
  auto = !auto;
  clearTimeout(timer);
  el("toggle").textContent = auto ? "Pause updates" : "Resume updates";
  el("cadence").textContent = auto ? "Checks repeat 60 seconds after each reading while this tab is running."
    : "Automatic checks paused. The last reading will age.";
  if (auto) void check();
});
save.onclick = () => {
  expire();
  if (!stale) download({mode:"live", at, status:exitStatus(rows), readings:rows},"splitproof-counts");
};
search.addEventListener("input", render);
filter.addEventListener("change", render);

const totals = demand(sample.rows);
el<HTMLAnchorElement>("snapshot").href = json(sample);
el<HTMLAnchorElement>("horizon").href = sample.horizon;
el("as-of").textContent = stamp(Date.parse(sample.until) / 1000);
el("total").textContent = usd(totals.total);
el("portion").textContent = (totals.adjusted / totals.total * 100).toFixed(1) + "%";
el("priced").textContent = sample.rows.filter(r => r.priced).length + " of " + totals.assets;
el("context").textContent = `${totals.markets} markets used ${totals.assets} of the ${sample.sampleSize} assets. ${usd(totals.adjusted)} was borrowed against ${totals.adjustedAssets} assets where one token represents a share count other than one. Stellar contracts held ${totals.held} of the ${totals.assets} assets.`;
const focus = sample.rows.slice(0,3);
el("context").textContent += " "+focus.map(r=>r.symbol).join(", ")+" accounted for "+
  (100*focus.reduce((n,r)=>n+debt(r),0)/totals.total).toFixed(1)+"% of sampled debt.";
el("position-total").textContent=borrowers.positions+" open positions across "+borrowers.addresses+" distinct addresses";
el("position-method").textContent="Counted across the same "+borrowers.markets+" markets at "+stamp(Date.parse(borrowers.until)/1000)+
  ". Includes small debts. Addresses can belong to the same person or to contracts. The earlier dollar snapshot stays fixed.";
el<HTMLAnchorElement>("position-file").href=json(borrowers);
const checkPositions=el<HTMLButtonElement>("check-positions");
const marketStatus=el("position-status");
let activeAsset="";
let revision=0;
function selectReport(symbol:string) {
  if(activeAsset===symbol)return;
  activeAsset=symbol;
  showCase(symbol);
  const version=++revision;
  const asset=sample.rows.find(r=>r.symbol===symbol);
  const counts=borrowers.rows.find(r=>r.symbol===symbol);
  const holding=balances.rows.find(r=>r.symbol===symbol);
  el("demand-title").textContent=symbol+" · External demand";
  el("qqq-debt").textContent=asset ? usd(debt(asset))+" borrowed · "+stamp(Date.parse(sample.until)/1000) : "Outside this borrowing sample";
  el("stellar-balance").textContent=holding ? "Stellar mainnet · "+Number(holding.tokens)+" "+symbol+
    " in "+holding.contracts+" contract"+(holding.contracts===1?"":"s")+" · "+holding.pools+
    " liquidity pools · "+balances.date.slice(0,10)+". Balances may include bridges." : "";
  const page=el<HTMLAnchorElement>("report-page");
  page.href="./operators.html?asset="+symbol+"#qqq";
  page.textContent=symbol+" report";
  el<HTMLAnchorElement>("report-json").href="/api/risk?asset="+symbol;
  checkPositions.hidden=!counts;
  checkPositions.disabled=!counts;
  checkPositions.textContent="Check "+symbol+" on Morpho";
  checkPositions.onclick=null;
  marketStatus.textContent="";
  if (!counts || !asset) return;
  const describe=(rows:{positions:number;topShareBps:number|null}[])=>{
    const top=rows[0].topShareBps;
    const n=rows.reduce((sum,r)=>sum+r.positions,0);
    return n+" open position"+(n===1?"":"s")+(rows.length>1?" across "+rows.length+" markets":
      top===null?"":" · largest held "+(top/100).toFixed(2)+"% of debt shares");
  };
  const record=describe(counts.markets)+" · saved "+stamp(Date.parse(borrowers.until)/1000);
  marketStatus.textContent=record;
  checkPositions.onclick=async()=>{
    checkPositions.disabled=true;
    marketStatus.textContent="Checking "+symbol+" collateral and outstanding positions…";
    try {
      const rows=await Promise.all(counts.markets.map(m=>readPositions(m.marketId,asset.origin)));
      if(version!==revision)return;
      marketStatus.textContent=describe(rows)+(rows.length===1?" · Morpho block "+rows[0].block:"")+" · checked "+stamp(Date.now()/1000);
    }catch{
      if(version===revision)marketStatus.textContent="Live check unavailable. "+record;
    }finally{if(version===revision)checkPositions.disabled=false}
  };
}
selectReport("QQQ");
document.querySelector("splitproof-quote")!.addEventListener("splitproof-quote",event=>{
  selectReport((event as CustomEvent).detail.symbol);
});
function showLoans() {
  const top = Math.max(...sample.rows.map(debt));
  el("loans").replaceChildren(...sample.rows.slice(0, showMore ? undefined : 5).map(row => {
    const line = piece("div", "", "market");
    const link = piece("button", row.symbol);
    link.title = "Read " + row.symbol + " above";
    link.addEventListener("click", () => {
      if (document.body.dataset.guide) {
        const capacity = document.querySelector<HTMLAnchorElement>(".next-stop")!;
        const destination = new URL(capacity.href);
        destination.searchParams.set("asset",row.symbol);
        location.assign(destination.href);
        return;
      }
      openRows.add(row.symbol);
      search.value = row.symbol;
      filter.checked = false;
      render();
      search.focus();
      el("watch").scrollIntoView();
      if (!auto) void check();
    });
    const bar = document.createElement("meter");
    bar.max = top;
    bar.value = debt(row);
    bar.setAttribute("aria-label", row.symbol + " debt relative to largest market group");
    const each = adjusted(row) ? Number(factor(BigInt(row.multiplier))).toFixed(6) : "1";
    const reading=borrowers.rows.find(asset=>asset.symbol===row.symbol);
    const counts=reading ? reading.positions+" position"+(reading.positions===1?"":"s")+" · " : "";
    line.append(link,bar,piece("b",usd(debt(row))),piece("span",counts+each+(each==="1"?" share":" shares")+" / token"));
    return line;
  }));
  el("expand").textContent = showMore ? "Show top five" : "Show all " + totals.assets + " assets";
  el("expand").setAttribute("aria-expanded", String(showMore));
}
el("expand").addEventListener("click", () => { showMore = !showMore; showLoans(); });
showLoans();

function showDelay() {
  const reported = document.querySelector<HTMLInputElement>("#delay-mode input:checked")!.value === "late";
  el("timeline").replaceChildren(...([0, 120, 180] as const).map(offset => {
    const step = replay(reported, offset);
    const card = piece("article", "");
    card.append(piece("b", "+" + step.offset + " s"), piece("h3", step.phase),
      piece("p", step.reading.level === "review" ? "Alert · Source 8 / registry 1" : "Counts agree · 8 / 8", "signal"),
      piece("small", "Without SplitProof"), piece("p", step.plain),
      piece("small", "With SplitProof"), piece("p", step.guarded));
    return card;
  }));
  el("outcome").textContent = reported
    ? "The count mismatch lasted 120 simulated seconds. The protected pool then withheld a price for 60 seconds until review."
    : "The mismatch persisted for the full 180 seconds. Both pools kept undervaluing the collateral.";
}
el("delay-mode").addEventListener("change", showDelay);
showDelay();

const track = el("alert-track");
const nextEvent = el<HTMLButtonElement>("next-event");
let selectedEvent = 1;
function selectEvent(index: number) {
  selectedEvent = index;
  const item = events[index];
  Array.from(track.children).forEach((button,i) => button.setAttribute("aria-pressed", String(index === i)));
  el("event-when").textContent = item.kind + " · " + new Date(item.at).toISOString().slice(11,23) + " UTC";
  el("event-title").textContent = "SNDK · " + item.title;
  el("event-detail").textContent = item.detail;
  const link = el<HTMLAnchorElement>("event-source");
  link.href = item.href;
  link.textContent = item.link;
  nextEvent.textContent = index === events.length - 1 ? "Start over" : "Next event";
}
events.forEach((item,i) => {
  const marker = document.createElement("button");
  marker.type = "button";
  marker.append(piece("b",item.offset),item.title);
  marker.onclick = () => selectEvent(i);
  track.append(marker);
});
nextEvent.onclick = () => selectEvent((selectedEvent + 1) % events.length);
selectEvent(selectedEvent);
const guidedSymbol = new URLSearchParams(location.search).get("asset");
if(location.hash==="#pilot-panel")document.querySelector<HTMLDetailsElement>("#pilot-panel")!.open=true;
if (guidedSymbol && location.hash === "#qqq" && /^[A-Z0-9]{1,12}$/.test(guidedSymbol)) {
  document.querySelector<PoolQuote>("splitproof-quote")!.selectAsset(guidedSymbol);
}
void check();
