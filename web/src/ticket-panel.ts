import { replayTicket, confirmTicket, type TicketRun } from "./ticket-proof.ts";
import { decimal } from "./exit-model.ts";
const el = (s: string) => document.getElementById(s)!;
const status = (s: string) => {
  el("ticket-status").textContent = s;
};
function link(title: string, hash: string) {
  const a = document.createElement("a");
  a.href = "https://stellar.expert/explorer/testnet/tx/" + hash;
  a.textContent = title + " ↗";
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}
export async function ticketPanel() {
  const check = el("ticket-check") as HTMLButtonElement;
  try {
    const r = await fetch("./credit-desk.json");
    if (!r.ok) throw Error();
    const run: TicketRun = await r.json();
    const { paid, limit, repaid, refund } = await replayTicket(run);
    const steps =
      "Upload program|Create market|Supply tUSD|Fund bid|Verify witnesses|Admit proposal|Excess|Draw|Repeat|Repay|Return deposit".split(
        "|",
      );
    run.steps.forEach((s, i) => {
      const li = document.createElement("li");
      li.append(link(steps[i] + " · " + s.hash, s.hash));
      el("ticket-steps").append(li);
    });
    ["Above limit · denied", "At limit · paid", "Second use · denied"].forEach((name, i) => {
      const s = run.steps[i + 6];
      const item = document.createElement("li"),
        b = document.createElement("b"),
        text = document.createElement("span");
      b.textContent = decimal(limit + (i === 0 ? 1n : 0n)) + " tUSD";
      text.textContent = name;
      const flow = document.createElement("span");
      flow.textContent = i === 1 ? decimal(paid) + " transferred" : "0 transferred";
      item.append(text, b, flow, link("Ledger " + s.ledger.toLocaleString("en-US"), s.hash));
      el("ticket-attempts").append(item);
    });
    el("ticket-id").textContent = "Signed proposal · SHA-256 " + run.ticket.proposal;
    el("ticket-close").textContent =
      "Borrower repaid " +
      decimal(repaid) +
      " tUSD. The maker recovered the full " +
      decimal(refund) +
      " tUSD deposit after expiry.";
    el("ticket-data").hidden = false;
    status("Saved replay · issuer, two witnesses and 11 transaction signatures verified locally.");
    check.disabled = false;
    check.onclick = async () => {
      check.disabled = true;
      status("Contacting Stellar Horizon…");
      try {
        await confirmTicket(run, (n) => status("Checking " + n + " of 11 transactions…"));
        status("11 of 11 confirmed on Stellar testnet · inputs, results and token transfers match.");
      } catch {
        status("Live verification incomplete. The saved replay is still available. Try again.");
      } finally {
        check.disabled = false;
      }
    };
  } catch {
    status("Could not verify the saved evidence. Reload to retry.");
  }
}
