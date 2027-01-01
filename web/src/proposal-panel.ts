import { curatorPanel } from "./curator-panel.ts";
import {
  exampleIntent,
  proposalQuery,
  verifyProposal,
  signReview,
  verifyReview,
  type ProposalFile,
  type ProposalIntent,
} from "../../sdk/src/proposal.ts";
import { canonical } from "./report-codec.ts";
import { replayPool, type Observation } from "./pool-reader.ts";
import { review } from "./account-review.ts";

const node = (id: string) => document.getElementById(id)!;
const button = (id: string) => node(id) as HTMLButtonElement;
const say = (id: string, v: string) => {
  node(id).textContent = v;
};
const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");
function download(data: object, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" }),
  );
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function proposalPanel() {
  let ticket = 0,
    valid = 0;
  const log = curatorPanel(download);
  const issue = button("issue");
  function clear() {
    log.clear();
    ticket++;
    valid = 0;
    issue.disabled = true;
    issue.onclick = null;
    node("pro-details").hidden = true;
    say("pro-note", "Choose a borrower and a positive amount.");
    say("pro-state", "");
    say("pro-result", "");
    for (const name of ["pro-save", "pro-demo", "pro-review"]) button(name).onclick = null;
  }
  function countdown() {
    if (!valid) return;
    const seconds = valid - Math.floor(Date.now() / 1000);
    if (seconds <= 0) {
      say("pro-clock", "Expired");
      say("pro-state", "Expired · historical record only. Read mainnet again.");
      node("pro-state").className = "risk";
      button("pro-review").disabled = true;
      log.expire();
    } else say("pro-clock", seconds + " s left");
  }
  setInterval(countdown, 1000);
  function set(
    snapshot: Observation,
    live: boolean,
    account: string,
    amount: string,
    shockBps: number,
    aprBps: number,
  ) {
    if (amount === "0.0000000") return;
    if (!live && snapshot.pool !== exampleIntent().pool) {
      say("pro-note", "Open the saved Fixed v2.1 example or select Read mainnet.");
      return;
    }
    say(
      "pro-note",
      live
        ? "SplitProof will read Stellar again. The signed result may use a newer ledger than the local screen. This does not approve a loan."
        : "Use the recorded Fixed v2.1 ledger. SplitProof signs the calculation as a historical example. No credit or funds are reserved.",
    );
    issue.disabled = false;
    issue.onclick = async () => {
      log.clear();
      const current = ++ticket;
      issue.disabled = true;
      valid = 0;
      node("pro-details").hidden = true;
      say("pro-result", "");
      node("pro-state").className = "";
      say("pro-state", "Checking the issuer, request, snapshot and account limit…");
      try {
        const i: ProposalIntent = {
          mode: live ? "live" : "example",
          pool: snapshot.pool,
          accounts: [...snapshot.accounts],
          account,
          amount,
          shockBps,
          aprBps,
          reference: random(),
        };
        const res = await fetch("/api/proposals?" + proposalQuery(i), {
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(30000),
        });
        if (!res.ok) throw Error("unavailable");
        const { file, state } = await verifyProposal((await res.json()) as ProposalFile, i);
        if (state === "EXPIRED") throw Error("expired");
        const p = file.proposal,
          s = file.snapshot as Observation;
        const recalculated = review(s, { account, requested: amount, shockBps, aprBps });
        const r = replayPool(s, shockBps, amount);
        if (!r.book || !r.prices) throw Error("no data");
        const { requested: _, ...book } = r.book;
        if (
          canonical(p.book) !== canonical(book) ||
          p.priceAt !== r.prices.at ||
          canonical(p.result.request) !== canonical(recalculated.request) ||
          p.result.interest30d !== recalculated.interest.grossForegone
        )
          throw Error("mismatch");
        if (current !== ticket) return;
        const q = p.result.request;
        node("pro-details").hidden = false;
        node("pro-state").className = "safe";
        say(
          "pro-state",
          "Verified · SplitProof signature and ledger replay match · " +
            (q.decision === "HOLD"
              ? "Hold new credit"
              : q.decision === "LIMIT"
                ? "Reduce the request"
                : "Within screen"),
        );
        say("pro-amount", q.proposed);
        say("pro-ledger", p.ledger.toLocaleString("en-US"));
        say("pro-digest", "Snapshot SHA-256 · " + p.snapshotHash);
        log.set(file, i);
        valid = p.expiresAt;
        button("pro-review").disabled = false;
        if (valid) countdown();
        else say("pro-clock", "Example only");
        button("pro-save").onclick = () =>
          download(file, "splitproof-" + i.mode + "-" + p.ledger + "-" + i.reference);
        button("pro-demo").onclick = async () => {
          const changed = structuredClone(file);
          changed.proposal.result.request.proposed = q.proposed === "0.0000000" ? "1.0000000" : "0.0000000";
          let rejected = false;
          try {
            await verifyProposal(changed, i);
          } catch {
            rejected = true;
          }
          if (current === ticket)
            say(
              "pro-result",
              rejected
                ? "Changed copy rejected. The original signed file is unchanged."
                : "Verification failed to detect the change.",
            );
        };
        button("pro-review").onclick = async () => {
          try {
            const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, [
              "sign",
              "verify",
            ])) as CryptoKeyPair;
            const receipt = await signReview(file, i, keys.privateKey);
            await verifyReview(file, i, receipt, keys.publicKey);
            const reviewer = await crypto.subtle.exportKey("jwk", keys.publicKey);
            if (current !== ticket) return;
            download({ demo: true, file, receipt, reviewer }, "splitproof-demo-review-" + p.ledger);
            say(
              "pro-result",
              "Review verified with a temporary local key. This is a simulation, not a Blend endorsement. Only the public key is included.",
            );
          } catch {
            if (current === ticket)
              say("pro-result", "Review unavailable. Check validity and browser support.");
          }
        };
      } catch {
        if (current === ticket) {
          node("pro-state").className = "risk";
          say(
            "pro-state",
            "No verified proposal. Check the inputs or refresh the observation. No fallback approval.",
          );
        }
      } finally {
        if (current === ticket) issue.disabled = false;
      }
    };
  }
  return { clear, set };
}
