import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./workspace.css";
import "./sdk-page.css";
import { SplitProof, type Assessment, type Request } from "../../sdk/src/index.ts";
import sample from "../../sdk/examples/spy.json" with {type:"json"};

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
  INSUFFICIENT_EXIT_LIQUIDITY: "The request exceeds 90% of quoted proceeds after existing debt.",
  LTV_LIMIT: "The request exceeds the remaining 70% collateral allowance.",
  NO_ROUTE: "Horizon returned no path for this sale size.",
  ROUTE_UNAVAILABLE: "The route lookup failed. Retry before drawing conclusions.",
  REFERENCE_HOLD: "The reference price or share count needs review.",
  INVALID_REPORT: "The signature, asset or report format could not be verified.",
  EXPIRED: "The observation expired. Request a fresh quote.",
  FUTURE_REPORT: "The report is ahead of your clock. Check the time first.",
  SOURCE_UNAVAILABLE: "The live service did not respond. Retry or choose signed replay.",
};
function input(): Request {
  return { asset: ticker.value, collateralUSD: Number(field("size").value) as Request["collateralUSD"],
    requestedLoan: field("loan").value.trim(), existingDebt: field("debt").value.trim() };
}
function code() {
  const q = input();
  const lines = ['import { SplitProof } from "@splitproof/sdk";'];
  if (!live) lines.push('import sample from "@splitproof/sdk/sample" with { type: "json" };');
  lines.push("", "const result = await SplitProof." + (live ? "evaluate" : "replay") + "({",
    "  asset: " + JSON.stringify(q.asset) + ", collateralUSD: " + q.collateralUSD + ",",
    "  requestedLoan: " + JSON.stringify(q.requestedLoan) + ", existingDebt: " + JSON.stringify(q.existingDebt),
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
  for (const id of ["quote","limit","available"]) set(id, "—");
  for (const id of ["verified","reason","timestamp"]) set(id, "");
  code();
}
function display(r: Assessment) {
  result = r;
  button("json").disabled = false;
  button("download").disabled = !r.report;
  set("verified", r.verified ? "Signature verified" : "Unverified");
  set("verdict", r.decision); el("verdict").dataset.decision = r.decision;
  set("reason", reason[r.reason]);
  set("quote", r.quotedUSDC ?? "—");
  set("limit", r.maximumCredit ?? "—");
  set("available", r.availableCredit ?? "—");
  const clock = () => {
    const remaining = (r.expiresAt ?? 0) - Math.floor(Date.now()/1000);
    set("timestamp", r.observedAt ? r.asset + " · " + utc(r.observedAt) +
      (!live ? " · Historical only" : remaining > 0 ? " · " + remaining + "s remaining" : " · Expired") : "");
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
    const r = live ? await SplitProof.evaluate(input(), saved) : await SplitProof.replay(input(), sample);
    if (id === revision) display(r);
  } catch {
    if (id !== revision) return;
    set("verdict", "Check amounts");
    set("reason", "Enter a positive loan and nonnegative debt with up to seven decimal places.");
  } finally { if (id === revision) button("run").disabled = false; }
}
function resetScan() {
  scanId++;
  el("pools").replaceChildren();
  button("scan").disabled = false;
  set("scan-status", "Check " + ticker.value + " against the reserves and oracles of two Blend pools.");
}
el("request").oninput = invalidate;
ticker.onchange = resetScan;
el("request").onsubmit = event => { event.preventDefault(); void run(); };
for (const id of ["replay","live"]) button(id).onclick = () => {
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
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-loan]")) b.onclick = () => {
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
