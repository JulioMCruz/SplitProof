import "./bidders.css";
import { decimal } from "./exit-model.ts";
import { replayBids, verifyBids } from "./committed-proof.ts";

type Study = Awaited<ReturnType<typeof replayBids>>;
type Pool = Study["control"];
type Amount = "paid" | "sold" | "proceeds" | "repaid";
type View = "all" | 0 | 1;

const el = (name: string) => document.getElementById("bid-" + name)!;
const verify = el("verify") as HTMLButtonElement;
const status = el("status");
const views = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-bid-view]"));
const pools = ["Standard credit", "With SplitProof"];
const sum = (side: Pool, field: Amount, view: View = "all") =>
  view === "all" ? side.loans.reduce((total, loan) => total + loan[field], 0n) : side.loans[view][field];
const duration = (seconds: number) =>
  Math.floor(seconds / 60) + "m " + String(seconds % 60).padStart(2, "0") + "s";

function link(type: "tx" | "account" | "contract", id: string, label: string) {
  const a = document.createElement("a");
  a.href = "https://stellar.expert/explorer/testnet/" + type + "/" + encodeURIComponent(id);
  a.textContent = label + " ↗";
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

function trail(side: Pool, index: number) {
  const container = document.createElement("div");
  const title = document.createElement("h3");
  title.textContent = pools[index];
  const receipts = document.createElement("div");
  receipts.className = "links";
  receipts.append(
    link("contract", side.pool, "Blend pool"),
    link("tx", side.offer, "Bid deposit"),
    link("tx", side.release, "Release"),
  );
  container.append(title, receipts);
  for (const [i, loan] of side.loans.entries()) {
    const record = document.createElement("div");
    record.className = "bid-record";
    const account = document.createElement("div");
    const borrower = i === 0 ? "A" : "B";
    const short = loan.user.slice(0, 5) + "…" + loan.user.slice(-5);
    account.append("Borrower " + borrower + " · ", link("account", loan.user, short));
    const timing = document.createElement("span");
    timing.textContent = duration(loan.seconds) + " to fill";
    const events = document.createElement("div");
    events.className = "links";
    events.append(
      link("tx", loan.loan, "Loan"),
      link("tx", loan.auction, "Auction"),
      link("tx", loan.fill, "Fill"),
    );
    record.append(account, timing, events);
    container.append(record);
  }
  return container;
}

function amount(name: string, debt: bigint) {
  const unit = document.createElement("small");
  unit.textContent = " tUSD";
  el(name).replaceChildren(decimal(debt), unit);
  el(name).dataset.outstanding = String(debt > 0n);
}

function draw(study: Study) {
  const { control, guarded } = study;
  const sides = [control, guarded];
  // Keep pool-level liabilities separate from borrower-level cash movements.
  for (const side of sides) {
    if (side.loans.length !== 2 || sum(side, "proceeds") + side.refund !== side.budget) {
      throw Error("Incomplete buyer settlement");
    }
  }
  amount("control", control.backstop);
  amount("guarded", guarded.backstop);
  const difference = control.backstop - guarded.backstop;
  const comparison =
    difference === 0n
      ? "Both pools transferred the same debt."
      : "The protected pool transferred " +
        decimal(difference > 0n ? difference : -difference) +
        " tUSD " +
        (difference > 0n ? "less" : "more") +
        " debt to its backstop.";
  el("delta").textContent = comparison + " The totals cover both loans in each pool.";

  function show(view: View) {
    for (const button of views)
      button.setAttribute("aria-pressed", String(button.dataset.bidView === String(view)));
    const label = view === "all" ? "Both borrowers" : view === 0 ? "Borrower A" : "Borrower B";
    el("view").textContent = label;
    const body = el("lines");
    body.replaceChildren();
    const line = (title: string, read: (side: Pool) => string, delivery = false) => {
      const row = document.createElement("tr");
      if (delivery) row.className = "bid-transfer";
      const heading = document.createElement("th");
      heading.scope = "row";
      heading.textContent = title;
      row.append(heading);
      for (const side of sides) {
        const cell = document.createElement("td");
        cell.textContent = read(side);
        row.append(cell);
      }
      body.append(row);
    };
    if (view === "all") line("Buyer deposit · tUSD", (s) => decimal(s.budget));
    line("Loan issued · tUSD", (s) => decimal(sum(s, "paid", view)));
    line("Repaid to pool · tUSD", (s) => decimal(sum(s, "repaid", view)));
    line("Delivered to buyer · tSPY", (s) => decimal(sum(s, "sold", view)), true);
    line("Paid from bid · tUSD", (s) => decimal(sum(s, "proceeds", view)), true);
    if (view === "all") line("Buyer refund · tUSD", (s) => decimal(s.refund));
    else line("Time to fill", (s) => duration(s.loans[view].seconds));
    el("delivery").textContent =
      view === "all"
        ? "Each fill delivered tSPY to the buyer and paid the liquidator from the same deposit. The buyer recovered the unused balance."
        : label +
          " delivered " +
          decimal(control.loans[view].sold) +
          " tSPY in the standard pool and " +
          decimal(guarded.loans[view].sold) +
          " tSPY in the protected pool. The bid was shared across both loans in each pool.";
  }
  views.forEach((button) => {
    button.onclick = () =>
      show(button.dataset.bidView === "all" ? "all" : button.dataset.bidView === "0" ? 0 : 1);
  });
  show("all");
  el("trail").replaceChildren(...sides.map(trail));
  el("signers").textContent =
    study.signatures +
    " signatures covered the protected bid. Two GitHub Actions runners under the same repository signed the terms. They share one administrator.";
  (el("run") as HTMLAnchorElement).href =
    "https://github.com/JulioMCruz/SplitProof/actions/runs/" + encodeURIComponent(study.runId);
  el("data").hidden = false;
}

async function load() {
  verify.disabled = true;
  status.textContent = "Reading recorded transactions…";
  try {
    const response = await fetch("./commitments.json", { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error("Recording unavailable");
    const raw = await response.json();
    const study = await replayBids(raw);
    draw(study);
    status.textContent = "Saved receipts replayed locally. Verify them against Stellar testnet.";
    verify.textContent = "Verify on testnet";
    verify.onclick = async () => {
      verify.disabled = true;
      status.textContent = "Checking public Stellar records…";
      let active = true;
      try {
        const checked = await verifyBids(raw, (n) => {
          if (active) status.textContent = "Checking Stellar testnet · " + n + " of " + study.count;
        });
        if (checked !== study.count || checked <= 0) throw Error("Incomplete verification");
        status.textContent =
          "Stellar testnet verified · " + checked + " of " + study.count + " checks passed.";
        verify.textContent = "Verify again";
      } catch {
        status.textContent =
          "Verification incomplete. Showing the saved replay only. Inspect the receipts or retry.";
        verify.textContent = "Retry verification";
      } finally {
        active = false;
        verify.disabled = false;
      }
    };
  } catch {
    el("data").hidden = true;
    status.textContent =
      "The two-borrower recording is unavailable or inconsistent. No results are shown for this experiment.";
    verify.textContent = "Retry loading";
    verify.onclick = () => void load();
  } finally {
    verify.disabled = false;
  }
}
void load();
