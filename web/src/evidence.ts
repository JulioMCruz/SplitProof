import missing from "./missing-run.json" with { type: "json" };
import late from "./late-run.json" with { type: "json" };
import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./evidence.css";
import "./workspace.css";
import { checks, side, timeline } from "./evidence-data.ts";
import { RESULTS, checked, type Found, type Result } from "./home-words.ts";
import type { Recorded } from "./fund-record.ts";
import fund from "./fund-recorded.json";

const verify = document.querySelector<HTMLButtonElement>("#verify")!;
const issues = document.querySelector<HTMLInputElement>("#issues")!;
const status = document.querySelector("#status")!;
const proofs = document.querySelector("#proofs")!;
const rows = new Map<Result, HTMLElement>();
function part(tag: string, text: string) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function link(hash: string, title: string) {
  const a = document.createElement("a");
  a.href = "https://stellar.expert/explorer/testnet/tx/" + hash;
  a.textContent = title + " ↗";
  a.target = "_blank";
  a.rel = "noreferrer";
  return a;
}
for (const { hash, title, detail } of timeline) {
  const item = part("li", "");
  item.append(link(hash, title), part("p", detail));
  document.querySelector("#receipts")!.append(item);
}
for (const { title, source, receipt, date, ids } of checks) {
  const group = part("article", "");
  const header = part("h3", title);
  const origin = part("span", date + " · ");
  origin.append(receipt ? link(receipt, source) : source);
  header.append(origin);
  group.append(header);
  for (const id of ids) {
    const row = part("div", "");
    const note = part("strong", "Unchecked");
    row.append(part("span", side(id)), part("b", RESULTS[id]), note);
    group.append(row);
    rows.set(id, note);
  }
  proofs.append(group);
}

function filter() {
  for (const row of rows.values()) row.parentElement!.hidden = issues.checked && row.dataset.state === "match";
  for (const group of proofs.querySelectorAll("article")) group.hidden = !group.querySelector("div:not([hidden])");
  document.querySelector<HTMLElement>("#empty")!.hidden = !!proofs.querySelector("article:not([hidden])");
}
issues.addEventListener("change", filter);

function paint(row: HTMLElement, answer: Found | null) {
  row.dataset.state = !answer ? "unknown" : answer.right ? "match" : "changed";
  row.textContent = !answer ? "No answer" : (answer.right ? "Matched · " : "Different · ") + answer.found;
}

verify.addEventListener("click", async () => {
  verify.disabled = issues.disabled = true;
  issues.checked = false;
  filter();
  for (const row of rows.values()) {
    row.textContent = "Checking…";
    delete row.dataset.state;
  }
  status.textContent = "Reading Stellar testnet…";
  try {
    const { results } = await import("./results.ts");
    const pending = results(fund as unknown as Recorded);
    let done = 0;
    const found = await Promise.all(Array.from(rows, async ([id, row]) => {
      const answer = await pending[id].catch(() => null);
      paint(row, answer);
      status.textContent = `Checked ${++done} of ${rows.size}…`;
      return answer;
    }));
    status.textContent = checked(found) + " " + new Date().toUTCString();
  } catch {
    for (const row of rows.values()) paint(row, null);
    status.textContent = "Could not read Stellar testnet. Try again.";
  } finally {
    verify.disabled = issues.disabled = false;
  }
});

function showRecovery() {
  if (location.hash === "#recovery") document.querySelector<HTMLDetailsElement>("#recovery")!.open = true;
}
showRecovery();
addEventListener("hashchange", showRecovery);

const labels: Record<string,string> = {
  upload: "Upload replay contract", stock: "Create test stock", stage: "Deploy replay contract",
  admin: "Assign test issuer", open: "Open both loans", baseline: "Confirm $755.16 per token",
  late_price: "New share price · $89.91", exposed: "Request $100 before report",
  still_late: "Both still quote $89.91", late_report: "Report 8 shares · pause",
  paused: "Request $100 during pause", late_review: "Confirm $719.28 · reopen",
  resumed: "Request $100 after review", final: "Check both debts"
};
const receipt = (label: string) => late.steps.find(s => s.label === label)!;
const zero = receipt("late_price").time;
const offset = (label: string) => receipt(label).time - zero;
const alert = late.samples.find(s => s.level === "review");
const delay = offset("late_report");
const review = offset("late_review");
const duration = (sec: number) => (sec > 0 ? "+" : "") + sec + "s";
for (const [value, text] of [
  [alert ? ((alert.observed / 1000) - zero).toFixed(1) + "s" : "—", "until local alert"],
  [delay + "s", "with the wrong value"],
  [(review - delay) + "s", "paused for review"]
]) {
  const metric = part("p", "");
  metric.append(part("b", value), text);
  document.querySelector("#late-metrics")!.append(metric);
}
document.querySelector("#late-alert")!.textContent =
  "The monitor saw eight shares at the source and one in the registry. It only raised an alert. SplitProof stopped quoting in the report transaction at " + duration(delay) + ".";
for (const [key,title,detail] of [
  ["exposed", "Before the report", "Both pools refused $100 for insufficient collateral."],
  ["paused", "After the report", "The control lent $100. SplitProof withheld the price and the loan."],
  ["resumed", "After review", "Both pools lent $100 at the corrected value."]
]) {
  const row = part("li", "");
  row.append(link(receipt(key).hash, duration(offset(key)) + " · " + title), part("p", detail));
  document.querySelector("#late-asks")!.append(row);
}
document.querySelector("#late-recovery")!.textContent =
  "The guardian confirmed $719.28 per token at " + duration(review) +
  ". The protected pool lent again " + (offset("resumed") - review) + " seconds later.";
for (const s of late.steps) {
  const row = part("div", "");
  const utc = new Date(s.time * 1000).toISOString().slice(11,19);
  row.append(link(s.hash, labels[s.label]), part("span", utc + " · " + duration(s.time-zero) + " · Ledger " + s.ledger));
  document.querySelector("#late-list")!.append(row);
}
const lateButton = document.querySelector<HTMLButtonElement>("#check-late")!;
lateButton.addEventListener("click", async () => {
  const info = document.querySelector("#late-status")!;
  lateButton.disabled = true;
  info.textContent = "Reading Stellar testnet…";
  try {
    const { verifyLate } = await import("./late-check.ts");
    const n = await verifyLate(late, i => { info.textContent = "Checked " + i + " of " + late.steps.length + "…"; });
    info.textContent = n + " receipts match, including all three loan decisions.";
  } catch (e) {
    info.textContent = e instanceof Error && e.message.startsWith("Unexpected receipt")
      ? e.message : "Could not confirm every receipt. Check the history links or try again.";
  } finally {
    lateButton.disabled = false;
  }
});

const missingLabels: Record<string,string> = {
  ...labels, stock:"Create test asset", open:"Confirm count and open loans", fresh:"Read both prices",
  before:"Both refuse $20,000", reverse_price:"Change price only · 1-for-8 fixture",
  expired:"Stale count · no guarded price", blocked:"Retry $20,000 in both pools",
  debts:"Check debts · $24,000 and $4,000", pay_back:"Repay $100 while paused",
  crash_open:"Separate pools · fresh count", change_one:"Price falls to $226.37",
  crash_price:"Read both prices after the fall", strike:"Request both liquidations",
  auction:"Confirm guarded auction"
};
const actions: Record<string,string[]> = {
  before:["Before the change","Both pools refused an extra $20,000."],
  blocked:["After expiry","The control lent $20,000. SplitProof supplied no price and the loan was refused."],
  pay_back:["Repayment","The protected debt fell to about $3,900 while borrowing stayed paused."]
};
for (const s of missing.steps) {
  const t = duration(s.time - missing.steps[4].time);
  const action = actions[s.label];
  if (action) {
    const item = part("li","");
    item.append(link(s.hash,t + " · " + action[0]),part("p",action[1]));
    document.querySelector("#missing-main")!.append(item);
  }
  const row = part("div","");
  const utc = new Date(s.time*1000).toISOString().slice(11,19);
  row.append(link(s.hash,missingLabels[s.label]),part("span",utc + " · " + t + " · Ledger " + s.ledger));
  document.querySelector("#missing-list")!.append(row);
}
const missingButton = document.querySelector<HTMLButtonElement>("#check-missing")!;
missingButton.addEventListener("click",async () => {
  const info = document.querySelector("#missing-status")!;
  missingButton.disabled = true;
  info.textContent = "Reading Stellar testnet…";
  try {
    const { verifyMissing } = await import("./missing-check.ts");
    const n = await verifyMissing(missing, i => { info.textContent = "Checked " + i + " of " + missing.steps.length + "…"; });
    info.textContent = n + " receipts match, including repayment and liquidation.";
  } catch (e) {
    info.textContent = e instanceof Error && e.message.startsWith("Unexpected receipt")
      ? e.message : "Could not confirm every receipt. Check Stellar history or try again.";
  } finally {
    missingButton.disabled = false;
  }
});
