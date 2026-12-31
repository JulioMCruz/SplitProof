import "./curator-study.css";
import { creditTradeoff } from "../../sdk/src/tradeoff.ts";
import { decimal } from "./exit-model.ts";
import { replayBids } from "./committed-proof.ts";
import { replayRenewal, verifyRenewal, type Renewal } from "./renewal-proof.ts";
const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const ids = ["rate", "odds", "recovery", "costs"];
async function economics() {
  const trial = replayBids(await (await fetch("./commitments.json")).json());
  const terms = (side: typeof trial.control) => decimal(side.loans.reduce((t, l) => t + l.paid, 0n));
  const compare = {
    standard: terms(trial.control),
    capped: terms(trial.guarded),
    standardDebt: decimal(trial.control.backstop),
    cappedDebt: decimal(trial.guarded.backstop),
  };
  const redraw = () => {
    const [rate, odds, recovery, cost] = ids.map((id) => input(id).valueAsNumber);
    ids.forEach(
      (id) =>
        (el(id + "-out").textContent = id === "costs" ? cost.toFixed(3) + " tUSD" : input(id).value + "%"),
    );
    const r = creditTradeoff({
      ...compare,
      annualBps: Math.round(rate * 100),
      days: 30,
      eventBps: Math.round(odds * 100),
      recoveryBps: recovery * 100,
      cost: input("costs").value,
    });
    const net = el("model-net");
    net.dataset.cut = String(r.outcome === "FAVOR_STANDARD");
    net.textContent = (Number(r.net) > 0 ? "+" : "") + r.net;
    el("model-choice").textContent =
      r.outcome === "FAVOR_CAP"
        ? "The cap covers its cost"
        : r.outcome === "FAVOR_STANDARD"
          ? "The cap costs more than it saves"
          : "Both policies break even";
    el("model-interest").textContent = r.foregoneInterest;
    el("model-benefit").textContent = r.expectedReduction;
    el("model-threshold").textContent =
      r.breakEvenBps === null ? "Unreachable" : (r.breakEvenBps / 100).toFixed(2) + "%";
  };
  ids.forEach((id) => (input(id).oninput = redraw));
  el("cost-flip").onclick = () => {
    input("costs").value = "0.01";
    redraw();
  };
  el("reset-model").onclick = () => {
    ids.forEach((id) => (input(id).value = input(id).defaultValue));
    redraw();
  };
  redraw();
}
economics().catch(() => {
  el("model-choice").textContent = "Could not verify the saved auction results";
  ids.forEach((id) => (input(id).disabled = true));
});
const status = el("lease-status"),
  button = el("lease-check") as HTMLButtonElement;
async function renewal() {
  const run: Renewal = await (await fetch("./renewal.json")).json();
  const r = replayRenewal(run);
  if (r.mode !== "renewal") throw Error("Expected voluntary repayment without auction");
  const rows: [number, string, string, string][] = [
    [3, "Buyer funds the bid", "36-ledger term", "4.8969057 locked"],
    [7, "Buyer extends the term", "Approval cleared", "1 loan open"],
    [8, "New signatures", "Credit reopens", "Same deposit"],
    [10, "Renewed bid expires", "2 loans open", "4.8969057 locked"],
    [12, "First repayment", "1 loan open", "4.8969057 locked"],
    [15, "Both loans repaid", "Buyer refunded", "0.0000000 locked"],
  ];
  for (const [i, title, detail, cash] of rows) {
    const row = document.createElement("div");
    row.className = "lease-row";
    for (const [tag, label] of [
      ["strong", title],
      ["span", detail],
      ["b", cash],
    ]) {
      const child = document.createElement(tag);
      child.textContent = label;
      row.append(child);
    }
    const a = document.createElement("a");
    a.href = "https://stellar.expert/explorer/testnet/tx/" + run.steps[i].hash;
    a.textContent = "Ledger " + run.steps[i].ledger + " ↗";
    row.append(a);
    el("lease-flow").append(row);
  }
  status.textContent = "Saved trial · " + r.seconds + " seconds from expiry check to refund · tUSD";
  button.disabled = false;
  button.onclick = async () => {
    button.disabled = true;
    status.textContent = "Checking Stellar testnet…";
    try {
      const count = await verifyRenewal(run, (n) => (status.textContent = "Checked " + n + " of " + r.count));
      status.textContent =
        count + " of " + r.count + " confirmed on Stellar testnet. Both rounds of signatures match.";
    } catch {
      status.textContent = "Network verification incomplete. The saved replay is still available.";
    } finally {
      button.disabled = false;
    }
  };
}
renewal().catch(() => {
  status.textContent = "Renewal evidence unavailable. Reload to retry.";
});
const pathButtons = document.querySelectorAll<HTMLButtonElement>("[data-path]");
const verifier = el("path-verify") as HTMLButtonElement;
let view = 0;
async function pathView(name: string) {
  const tick = ++view;
  const tell = (s: string) => {
    if (tick === view) el("path-status").textContent = s;
  };
  pathButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.path === name)));
  for (const id of [
    "path-flow",
    "path-list",
    "path-detail",
    "path-program",
    "path-summary",
    "path-status",
    "path-total",
  ])
    el(id).replaceChildren();
  el("path-summary").textContent = "Reading saved transactions…";
  verifier.disabled = true;
  const run: Renewal = await (await fetch("./" + name + ".json")).json();
  const r = replayRenewal(run);
  if (r.mode !== name) throw Error("Unexpected trial");
  if (view !== tick) return;
  const sale = name === "liquidation";
  const link = (i: number) => {
    const step = run.steps[i],
      a = document.createElement("a");
    a.textContent = "Ledger " + step.ledger + " ↗";
    a.href = "https://stellar.expert/explorer/testnet/tx/" + step.hash;
    return a;
  };
  const line = (i: number, title: string, state: string, cash: string) => {
    const row = document.createElement("div");
    row.className = "lease-row";
    const b = document.createElement("strong"),
      detail = document.createElement("span"),
      balance = document.createElement("b");
    b.textContent = title;
    detail.textContent = state;
    balance.textContent = cash;
    row.append(b, detail, balance, link(i));
    el("path-flow").append(row);
  };
  const amount = (n: bigint) => decimal(n) + " tUSD";
  const elapsed = (n: number) => Math.floor(n / 60) + "m " + String(n % 60).padStart(2, "0") + "s";
  el("path-summary").textContent = sale
    ? "Both auctions filled · zero debt to the backstop"
    : "Both borrowers paid · both auctions cancelled";
  el("path-detail").textContent = sale
    ? "Two separate liquidators paid " +
      amount(r.fills[0].cash + r.fills[1].cash) +
      " to the pool. The buyer received " +
      decimal(r.fills[0].sold + r.fills[1].sold) +
      " tSPY. The remaining cash went back to the buyer."
    : "Each borrower paid the pool in the same operation that removed their auction. No collateral was sold. The buyer recovered the entire deposit.";
  line(3, "Buyer funds bid", "One transfer", amount(r.terms.budget));
  line(7, "Renewal clears approval", "A owes the pool", "Credit paused");
  line(8, "Two new signatures", "Same deposit", "Credit reopens");
  line(10, "Renewed bid expires", "Two open loans", amount(r.terms.budget));
  line(11, "Auction A opens", "Full position", "After expiry");
  line(12, "Auction B opens", "Full position", "After expiry");
  for (const [j, i] of [13, 15].entries()) {
    const role = j ? "B" : "A";
    line(
      i,
      sale ? "Liquidator pays for " + role : role + " cancels by paying",
      sale ? elapsed(r.fills[j].seconds) + " after open" : "Full repayment",
      amount(sale ? r.fills[j].cash : r.repayments[j]),
    );
    if (j === 0)
      line(14, "One loan remains", "Escrow retained", amount(sale ? r.fills[0].remaining : r.terms.budget));
  }
  if (sale) line(16, "No open loans", "Unused escrow", amount(r.refund));
  line(r.count - 2, "Buyer refund", elapsed(r.seconds) + " from expiry check", amount(r.refund));
  el("path-program").textContent =
    "Program " +
    r.digest.slice(0, 12) +
    "… · " +
    (sale ? "Same renewal WASM as the voluntary repayment trial" : "Optional rescue build") +
    " · " +
    r.count +
    " transactions";
  el("path-total").textContent = "Inspect all " + r.count + " transactions";
  run.steps.forEach((step, i) => {
    const row = document.createElement("div");
    row.append(step.label, link(i));
    el("path-list").append(row);
  });
  verifier.disabled = false;
  tell("Saved evidence checked locally");
  verifier.onclick = async () => {
    verifier.disabled = true;
    try {
      const n = await verifyRenewal(run, (n) => tell("Confirmed " + n + " of " + r.count));
      tell(n + " of " + r.count + " transactions confirmed on Stellar testnet. Both signature rounds match.");
    } catch {
      tell("Online verification incomplete. View the archived evidence or retry.");
    } finally {
      if (view === tick) verifier.disabled = false;
    }
  };
}
function selectPath(name: string) {
  const expected = view + 1;
  pathView(name).catch(() => {
    if (expected === view) el("path-summary").textContent = "Could not verify this recording. Try again.";
  });
}
pathButtons.forEach((b) => (b.onclick = () => selectPath(b.dataset.path!)));
selectPath("liquidation");
