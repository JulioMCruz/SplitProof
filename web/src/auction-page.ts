import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./workspace.css";
import "./auction.css";
import { projectFill, controlPrincipal, cappedPrincipal } from "./fill-clock.ts";
import book from "./observed-book.json" with { type: "json" };
import { decimal } from "./exit-model.ts";
import { bid, quantity, replayTrial, verifyTrial, type Trial } from "./settlement.ts";

const el = (id: string) => document.getElementById(id)!;
const money = (n: bigint) => decimal(n);
const friendly = (v: string) =>
  Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const link = (network: string, tx: string, label: string) =>
  '<a href="https://stellar.expert/explorer/' +
  network +
  "/tx/" +
  tx +
  '" target="_blank" rel="noopener noreferrer">' +
  label +
  " ↗</a>";
const fmt = (s: number) => Math.floor(s / 60) + "m " + String(s % 60).padStart(2, "0") + "s";
const label = ["Loan issued", "Auction opened", "Debt to backstop"];
const steps = [...document.querySelectorAll<HTMLButtonElement>("[data-mode]")];
const verify = el("confirm") as HTMLButtonElement;
function mainnet() {
  el("book-facts").textContent =
    "Ledger " +
    book.ledger.toLocaleString("en-US") +
    " · " +
    book.events +
    " borrow events led to " +
    book.observed +
    " accounts. Three matched the same collateral and debt pair.";
  const row = (key: string, xlm: string, debt: string, quote: string) =>
    "<tr><th>" +
    key +
    "</th><td>" +
    friendly(xlm) +
    "</td><td>" +
    friendly(debt) +
    "</td><td>" +
    quote +
    "</td></tr>";
  el("accounts").innerHTML =
    book.accounts
      .map((a, i) => row(link("public", a.tx, "Loan " + (i + 1)), a.xlm, a.debt, a.quote))
      .join("") +
    row("Separate", book.xlm, book.debt, book.separate) +
    row("Combined", book.xlm, book.debt, book.together);
  el("book-result").textContent =
    "Selling together quoted " +
    decimal(BigInt(book.gapUnits)) +
    " USDC less. The combined quote still covered all " +
    book.debt +
    " USDC of debt.";
}
mainnet();

async function load() {
  const res = await fetch("./settlement.json");
  if (!res.ok) throw Error("Recording unavailable");
  const trial: Trial = await res.json();
  const arms = replayTrial(trial);
  const [control, protectedArm] = arms;
  function show(mode: number) {
    steps.forEach((b, i) => b.setAttribute("aria-pressed", String(i === mode)));
    el("clock").textContent = [
      "Same request · 7.00 tUSD",
      "Same synthetic mark · 3.80 tUSD per lot",
      "100% filled · test tokens",
    ][mode];
    el("arms").innerHTML = arms
      .map((a, i) => {
        const amount = mode === 2 ? a.residual : a.principal;
        const item = (key: string, value: string) => "<div><dt>" + key + "</dt><dd>" + value + "</dd></div>";
        const split =
          (Number(mode === 2 ? a.paid : mode === 1 ? 38000000n : bid) * 100) / Number(a.principal);
        const stage = [a.loan, a.auction, a.fill][mode];
        const stats =
          mode === 0
            ? item("Collateral · tSPY", money(quantity)) +
              item("Test buyer budget", money(bid)) +
              item("Unissued credit", money(70000000n - a.principal))
            : mode === 1
              ? item("Oracle mark per lot", "≈3.80") +
                item("Debt shares", money(a.principal)) +
                item("Auction start", a.auction.ledger.toLocaleString("en-US"))
              : item("Principal", money(a.principal)) +
                item("Repaid to pool", money(a.paid)) +
                item("Collateral sold · tSPY", money(a.lot)) +
                item("Buyer paid", money(a.received)) +
                item("Time to fill", fmt(a.seconds));
        return (
          '<article class="' +
          (i ? "protected" : "control") +
          '"><div class="armhead"><h2>' +
          (i ? "With SplitProof" : "Standard credit") +
          "</h2>" +
          link("testnet", stage.hash, ["Loan", "Auction", "Fill"][mode] + " receipt") +
          "</div>" +
          '<div class="amount">' +
          money(amount) +
          ' <small>tUSD</small></div><div class="unit">' +
          (mode === 1 ? "Principal at risk" : label[mode]) +
          "</div>" +
          '<meter min="0" max="100" value="' +
          Math.min(100, split) +
          '" aria-label="' +
          ["Buyer coverage", "Mark coverage", "Principal recovered"][mode] +
          '"></meter><dl>' +
          stats +
          "</dl></article>"
        );
      })
      .join("");
    el("conclusion").textContent = [
      "The cap leaves " + money(control.principal - protectedArm.principal) + " tUSD unissued.",
      "Both loans entered liquidation.",
      "The protected pool transferred " +
        money(control.residual - protectedArm.residual) +
        " tUSD less debt to the backstop.",
    ][mode];
    el("note").textContent = [
      "The bars compare the same buyer budget with each loan.",
      "The test feed marks both lots below their debt. The buyer budget stays fixed.",
      "Bars show principal recovered. Interest accrues until the fill. The buyer is a prefunded test contract.",
    ][mode];
  }
  steps.forEach((b, i) => (b.onclick = () => show(i)));
  show(2);
  verify.disabled = false;
  verify.onclick = async () => {
    verify.disabled = true;
    const status = el("audit");
    status.textContent = "Checking both Blend deployments…";
    try {
      const count = await verifyTrial(
        trial,
        (n) => (status.textContent = "Checking testnet receipts · " + n + " of 9"),
      );
      status.textContent =
        count + " of 9 transactions and both pool code hashes verified on Stellar testnet.";
      verify.textContent = "Check again";
    } catch {
      status.textContent =
        "Verification incomplete. Inspect each receipt or retry. Recorded amounts remain visible.";
    } finally {
      verify.disabled = false;
    }
  };
}
load().catch(() => {
  steps.forEach((b) => (b.disabled = true));
  el("conclusion").textContent =
    "Recorded settlement unavailable. Reload or inspect the signed transactions in the repository.";
  el("clock").textContent = "Not verified";
});
const delay = el("delay") as HTMLInputElement;
const presets = [...document.querySelectorAll<HTMLButtonElement>("[data-tick]")];
function estimate() {
  const tick = Number(delay.value);
  el("tick").textContent = String(tick);
  presets.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tick === delay.value)));
  el("projection").innerHTML = [controlPrincipal, cappedPrincipal]
    .map((p, i) => {
      const r = projectFill(p, tick);
      return (
        "<div><b>" +
        (i ? "With SplitProof" : "Standard credit") +
        '</b><strong class="' +
        (r.ready ? (r.uncovered ? "loss" : "clear") : "waiting") +
        '">' +
        (r.uncovered === null ? "Wait" : decimal(r.uncovered) + " tUSD to backstop") +
        "</strong><small>Sale " +
        decimal(r.proceeds) +
        " · Repayment " +
        decimal(r.shares) +
        " tUSD</small></div>"
      );
    })
    .join("");
}
delay.oninput = estimate;
presets.forEach(
  (b) =>
    (b.onclick = () => {
      delay.value = b.dataset.tick!;
      estimate();
    }),
);
estimate();
