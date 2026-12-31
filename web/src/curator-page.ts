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
