import "./workout.css";
import { fundedReady } from "./funded-view.ts";
import { replayRecovery, confirmRecovery, type RecoveryRun } from "./workout-check.ts";
import { buyerCost, readCurve, unit } from "./buyer-cost.ts";
import { decimal } from "./exit-model.ts";

const el = (name: string) => document.getElementById("wo-" + name)!;
const say = (name: string, text: string) => {
  el(name).textContent = text;
};
const input = (name: string) => el(name) as HTMLInputElement;
const fixed = (n: bigint, d = 4) => (Number(n) / Number(unit)).toFixed(d);
const signed = (n: bigint) => {
  const amt = n < 0n ? -n : n;
  return (n < 0n ? "−" : n > 0n ? "+" : "") + (amt > 0n && amt < 1000n ? decimal(amt) : fixed(amt));
};
const qty = (n: bigint) => fixed(n, 1);
const cash = (n: bigint) => decimal(n) + " tUSD";
async function load() {
  const [a, b] = await Promise.all([fetch("/workout.json"), fetch("/blend-curve.csv")]);
  if (!a.ok || !b.ok) throw Error("Receipts unavailable");
  const run: RecoveryRun = await a.json();
  const receipt = replayRecovery(run);
  const curve = readCurve(await b.text());
  for (const [name, label] of Object.entries({
    sign: "vault-C",
    exit: "vault-settle",
    start: "auction-start",
    fill: "auction-fill",
  })) {
    const tx = run.steps.find((s) => s.label === label)!;
    (el(name) as HTMLAnchorElement).href = "https://stellar.expert/explorer/testnet/tx/" + tx.hash;
  }
  say("paid", cash(receipt.vaultPaid));
  say("change", cash(receipt.change));
  say(
    "zero",
    "The buyer received 20 tLOT. Debt cleared " +
      receipt.vaultSeconds +
      " seconds after draw, " +
      receipt.lockedSeconds +
      " seconds after deposit. C did not sign again.",
  );
  say(
    "actual",
    "The buyer targeted 80% of the lot. Blend filled at tick " +
      receipt.tick +
      ", " +
      receipt.auctionSeconds +
      " seconds after the auction opened.",
  );
  say("bid", cash(receipt.paid));
  say("stock", qty(receipt.acquired) + " tLOT");
  say("left", qty(20n * unit - receipt.acquired) + " tLOT");
  say(
    "direct-zero",
    "Debt cleared " +
      receipt.directSeconds +
      " seconds after draw. Neither pool passed debt to the backstop.",
  );
  const cross = curve.find((f) => buyerCost(f, 4000000n).priceDiff < 0n)?.tick;
  if (!cross) throw Error("Missing unit-cost crossover");
  const observed = buyerCost(receipt, 4000000n);
  say(
    "benchmark",
    "In the recorded fill, the buyer paid " +
      fixed(observed.auction.breakEven) +
      " tUSD per tLOT versus 0.5000 with a commitment. Waiting until tick " +
      cross +
      " reversed the unit-cost advantage in the local test.",
  );
  let local = false;
  function update() {
    const cents = (id: string) => BigInt(input(id).value) * 100000n;
    const tick = Number(input("tick").value),
      mark = cents("mark"),
      lock = cents("lock"),
      fee = cents("fees");
    const active = local ? curve[tick - 1] : receipt;
    const { vault, auction, delta, best } = buyerCost(active, mark, lock, fee);
    for (const [name, value] of [
      ["mark", mark],
      ["lock", lock],
      ["fees", fee],
    ] as const)
      say(name + "-label", fixed(value, 2) + " tUSD");
    say("tick-label", String(tick) + " / 200");
    say("source", local ? "Local Blend replay · Tick " + tick : "Stellar testnet fill · Tick " + tick);
    const states = curve.map((f) => buyerCost(f, mark, lock, fee));
    const gapTick = states.findIndex((r) => r.delta < 0n);
    const profits = states.map((r) => Number(r.auction.pnl) / 1e7);
    const base = Number(vault.pnl) / 1e7;
    const bottom = Math.min(-0.1, base, ...profits),
      top = Math.max(0.1, base, ...profits);
    const x = (i: number) => 7 + (i * 586) / 199;
    const y = (value: number) => 105 - (96 * (value - bottom)) / (top - bottom);
    const line = (id: string, d: string) => el(id).setAttribute("d", d);
    line("null", "M7 " + y(0) + " H593");
    line("baseline", "M7 " + y(base) + " H593");
    line("cursor", "M" + x(tick - 1) + " 6 V108");
    line("curve", profits.map((v, i) => (i ? "L" : "M") + x(i) + " " + y(v)).join(" "));
    el("dot").setAttribute("cx", String(x(tick - 1)));
    el("dot").setAttribute("cy", String(y(profits[tick - 1])));
    say(
      "break",
      gapTick === -1
        ? "Commitment never trails"
        : gapTick === 0
          ? "Auction leads throughout"
          : "Auction P&L leads from tick " + (gapTick + 1),
    );
    say(
      "comparison",
      "The teal line shows the buyer’s auction result. The solid horizontal line shows the fixed commitment. The dotted line is zero. " +
        (gapTick !== -1 && profits[gapTick] < 0 ? "At the crossover, both trades still lose money." : ""),
    );
    say(
      "chart-title",
      "Local auction results from " +
        profits[0].toFixed(3) +
        " to " +
        profits[199].toFixed(3) +
        " tUSD versus " +
        base.toFixed(3) +
        " for committing. " +
        el("break").textContent,
    );
    const rows = el("table");
    rows.replaceChildren();
    for (const values of [
      ["Received · tLOT", qty(vault.qty), qty(auction.qty)],
      ["Spent · tUSD", fixed(vault.cash), fixed(auction.cash)],
      ["Extra costs", fixed(lock, 2), fixed(fee, 2)],
      ["Break-even / tLOT", fixed(vault.breakEven), fixed(auction.breakEven)],
      ["Marked P&L", signed(vault.pnl), signed(auction.pnl)],
    ]) {
      const tr = document.createElement("tr");
      values.forEach((value, j) => {
        const cell = document.createElement(j ? "td" : "th");
        cell.textContent = value;
        tr.append(cell);
      });
      rows.append(tr);
    }
    const prefix =
      best === "pass"
        ? "Both lose at this mark. Passing costs zero. "
        : best === "tie"
          ? "The two trades tie. "
          : "";
    const gap = delta < 0n ? -delta : delta;
    say(
      "verdict",
      prefix +
        (gap === 0n
          ? ""
          : (delta > 0n ? "The commitment" : "The auction") +
            " leads by " +
            (gap < 1000n ? decimal(gap) : fixed(gap)) +
            " tUSD for these quantities."),
    );
  }
  function reset() {
    local = false;
    input("mark").value = "40";
    input("tick").value = String(receipt.tick);
    input("lock").value = input("fees").value = "0";
    update();
  }
  for (const id of ["mark", "lock", "fees"]) input(id).oninput = update;
  input("tick").oninput = () => {
    local = Number(input("tick").value) !== receipt.tick;
    update();
  };
  el("reset").onclick = reset;
  el("shock").onclick = () => {
    input("mark").value = "40";
    update();
  };
  el("rebound").onclick = () => {
    input("mark").value = "60";
    update();
  };
  el("recorded").onclick = () => {
    input("tick").value = String(receipt.tick);
    local = false;
    update();
  };
  el("late").onclick = () => {
    input("tick").value = "200";
    local = true;
    update();
  };
  reset();
  const stages: Record<string, string> = {
    create: "Deploy",
    seed: "Supply 200",
    fund: "Deposit 60",
    B: "B draws 42.75",
    repay: "B repays",
    terms: "Offer terms",
    C: "C signs and draws 8.55",
    early: "Early close blocked",
    locked: "Release blocked",
    start: "Auction opens",
    settle: "Debt repaid from escrow",
    again: "Repeat blocked",
    fill: "Buyer fills auction",
  };
  const people = new Map([
    [run.keeper, "Keeper"],
    [run.people.first, "B"],
    [run.people.second, "C"],
    [run.people.maker, "Buyer"],
    [run.people.lender, "Lender"],
  ]);
  run.steps.forEach((step, i) => {
    const [side, op] = step.label.split("-");
    const tr = document.createElement("tr");
    const action = tr.insertCell();
    action.textContent = op ? (side === "vault" ? "Vault · " : "Auction · ") + stages[op] : "Upload WASM";
    tr.insertCell().textContent = people.get(receipt.sources[i])!;
    const a = document.createElement("a");
    a.href = "https://stellar.expert/explorer/testnet/tx/" + step.hash;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = step.ledger.toLocaleString("en-US");
    tr.insertCell().append(a);
    el("ledgers").append(tr);
  });
  el("audit").hidden = false;
  el("facts").hidden = false;
  say("status", "24 signed transactions checked locally. Verify the results against Horizon.");
  // The cover uses the same verified receipt and local Blend curve as the detailed calculator.
  // Keep the chart scale fixed across all three samples, with a zero baseline.
  const choices = [
    ["sample", receipt],
    ["cross", curve[cross - 1]],
    ["final", curve[curve.length - 1]],
  ] as const;
  const scale = Math.max(...choices.map(([, fill]) => {
    const { vault, auction } = buyerCost(fill, 4000000n);
    return Math.max(Number(vault.breakEven), Number(auction.breakEven));
  }));
  let selected = receipt.tick;
  function preview(index: number) {
    const [, fill] = choices[index];
    selected = fill.tick;
    const { vault, auction, priceDiff } = buyerCost(fill, 4000000n);
    for (const [id, trade] of [["fixed", vault], ["auction", auction]] as const) {
      say(id + "-lot", qty(trade.qty) + " tLOT");
      say(id + "-price", fixed(trade.breakEven));
      el(id + "-bar").style.width = (100 * Number(trade.breakEven)) / scale + "%";
    }
    const cheaper = priceDiff > 0n ? "SplitProof" : "Blend";
    const saving = Math.abs(Number(priceDiff)) / Math.max(Number(vault.breakEven), Number(auction.breakEven));
    say("edge", cheaper + " cost " + (saving * 100).toFixed(2) + "% less per unit at tick " + selected + ".");
    say("caveat", index === 0
      ? "Recorded fill, before fees. At a 0.40 mark, both buyers lost value. Passing was better."
      : index === 1
        ? "First cheaper auction tick before fees, if still available. The buyer gets fewer units. Both lose at 0.40."
        : "Same 20 units, if still available. At 0.40 both trades lose value before fees. Passing was better.");
    choices.forEach(([id, option], i) => {
      say(id, option.tick + (i === 0 ? " · Testnet" : " · Local"));
      el(id).setAttribute("aria-pressed", String(i === index));
    });
  }
  choices.forEach(([id], i) => { el(id).onclick = () => preview(i); });
  el("explore").onclick = () => {
    input("tick").value = String(selected);
    local = selected !== receipt.tick;
    update();
  };
  preview(0);
  el("placeholder").hidden = true;
  el("preview").hidden = false;
  (el("settlement") as HTMLAnchorElement).href = (el("exit") as HTMLAnchorElement).href;
  el("settlement").hidden = false;
  const quick = el("quick") as HTMLButtonElement;
  quick.disabled = false;
  say("check", "24 signed transactions checked locally. Confirm on Stellar.");
  const button = el("verify") as HTMLButtonElement;
  const report = (message: string) => {
    say("status", message);
    say("check", message);
  };
  quick.onclick = button.onclick = async () => {
    quick.disabled = button.disabled = true;
    report("Checking Stellar testnet…");
    try {
      await confirmRecovery(run, (n) => report(n + " of 24 checked…"));
      report("24 of 24 confirmed by Stellar testnet. Both closing balances show zero debt shares.");
    } catch {
      report("Network confirmation incomplete. Retry or use the signed recording offline.");
    } finally {
      quick.disabled = button.disabled = false;
    }
  };
}
const workoutReady = load().catch(() => {
  const message = "Unable to verify this recording. Reload before using the comparison.";
  for (const id of ["check", "placeholder", "status"]) say(id, message);
});

// Direct links can land before the cover and bid ledger finish expanding.
// Restore the requested section once, unless the visitor has already interacted.
const initialHash = location.hash;
if (["#workout", "#funded", "#backstop", "#wo-lab", "#depth", "#joint-depth", "#handoff"].includes(initialHash)) {
  const guard = new AbortController();
  for (const event of ["wheel", "touchstart", "pointerdown", "keydown", "hashchange"]) {
    window.addEventListener(event, () => guard.abort(), { once: true, passive: true, signal: guard.signal });
  }
  const ready = document.readyState === "complete" ? Promise.resolve() :
    new Promise<void>((resolve) => window.addEventListener("load", () => resolve(), { once: true }));
  Promise.all([ready, fundedReady, workoutReady, document.fonts.ready]).then(() => {
    if (!guard.signal.aborted && location.hash === initialHash) {
      document.getElementById(initialHash.slice(1))?.scrollIntoView({ block: "start" });
    }
    guard.abort();
  });
}
