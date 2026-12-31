import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./workspace.css";
import "./incident.css";
import { incident, historyUrl } from "./incident.ts";
import { decimal } from "./exit-model.ts";
const el = (id: string) => document.getElementById(id)!;
const fmt = (x: number) => x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
async function load() {
  const raw: Parameters<typeof incident>[0] = await (await fetch("./yieldblox.json")).json();
  const report = await incident(raw);
  el("history").setAttribute("href", historyUrl);
  el("exposure").textContent = fmt(Number(decimal(report.debt)));
  el("minimum").textContent = decimal(report.minimum).replace(/\B(?=(\d{3})+\.)/g, ",") + " USDC";
  const buttons = document.querySelectorAll<HTMLButtonElement>("[data-days]");
  function update(n: 1 | 7 | 30) {
    const { volume, trades, ratio } = report.window(n);
    el("ratio").textContent = fmt(ratio) + "×";
    el("market").textContent = "Direct trading volume · USDC · " + trades.toLocaleString("en-US") + " trades";
    el("amount").textContent = fmt(Number(decimal(volume)));
    el("volume").style.width = 100 / ratio + "%";
    el("summary").textContent =
      "The loan was " +
      fmt(ratio) +
      " times the volume traded " +
      (n === 1 ? "the previous day." : "over the previous " + n + " days.");
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.days) === n)));
  }
  buttons.forEach((b) => (b.onclick = () => update(Number(b.dataset.days) as 1 | 7 | 30)));
  update(1);
  raw.transactions.forEach(({ hash, ledger, time, change }, i) => {
    const row = document.createElement("a");
    row.href = "https://stellar.expert/explorer/public/tx/" + hash;
    for (const v of [
      time.slice(11, 19) + " UTC",
      i % 2 ? "Loan" : "Collateral",
      Number(change.amount).toLocaleString("en-US", { minimumFractionDigits: 7, maximumFractionDigits: 7 }) +
        " " +
        (change.asset_code ?? "XLM"),
      "Ledger " + ledger + " ↗",
    ]) {
      const span = document.createElement("span");
      span.textContent = v;
      row.append(span);
    }
    el("transfers").append(row);
  });
  el("comparison").hidden = false;
  el("archive-status").textContent =
    "Archive checked against the published digest · 4 transfers and 30 daily observations";
}
load().catch(
  () => (el("archive-status").textContent = "Could not confirm the archived data. Reload to try again."),
);
