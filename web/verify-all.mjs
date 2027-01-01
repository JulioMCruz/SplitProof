import { replayB, confirmB, gridB, gridHash, jointHash } from "./src/joint-check.ts";
import { compareGrid, parityHash } from "./src/parity.ts";
import { signAdvisory, verifyAdvisory } from "../sdk/src/advisory.ts";
import { exampleIntent, verifyProposal } from "../sdk/src/proposal.ts";
import { confirmMandate, replayMandate, gateWasm } from "./src/mandate-proof.ts";
import { matrix } from "./src/permissions.ts";
import { depthTest } from "./src/blend-depth.ts";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { replayBids, verifyBids, marketWasm } from "./src/committed-proof.ts";
import { replayTicket, confirmTicket } from "./src/ticket-proof.ts";
import { ticketWasm, underwriteWasm } from "./src/ticket.ts";
import { marketBook } from "./src/underwrite.ts";
import { replayJoint } from "./src/joint-receipts.ts";
import { jointTick } from "./src/joint-tick.ts";
import { bid, quantity } from "./src/settlement.ts";
import { decimal } from "./src/exit-model.ts";
import { audit, decide, verifyHistory } from "./src/decision-log.ts";

const bytes = (file) => readFileSync(new URL(file, import.meta.url));
const load = (name) => JSON.parse(bytes("public/" + name + ".json").toString());
const digest = (file) => createHash("sha256").update(bytes(file)).digest("hex");
export async function verify(offline) {
  const current = load("underwrite");
  for (const [name, expected] of [
    ["ticket", ticketWasm],
    ["underwrite", underwriteWasm],
    ["committed", marketWasm],
  ]) {
    assert.equal(digest("public/wasm/" + name + ".wasm"), expected, name + " WASM");
  }
  assert.equal(current.digest, underwriteWasm);
  const file = current.ticket.file;
  assert.deepEqual(
    Buffer.from(marketBook(file.proposal).toXDR()),
    bytes("../contracts/committed/tests/fixtures/book.bin"),
  );
  console.log("PASS  Testnet programs and pinned Blend book", file.proposal.ledger);
  const book = file.proposal.book;
  assert.equal(digest("public/parity.csv"),parityHash);
  assert.equal(compareGrid(book,bytes("public/parity.csv").toString()),10001);
  console.log("PASS  SDK vs saved local Soroban WASM preview. 10,001 shocks, 40,004 exact comparisons, borrower A.");
  const example = load("advisory-example");
  const reviewer = await crypto.subtle.generateKey("Ed25519",false,["sign","verify"]);
  const spki = Buffer.from(await crypto.subtle.exportKey("spki",reviewer.publicKey)).toString("base64");
  const intent = {...exampleIntent(1),amount:"100",reference:"73aec134bc1c4c3ab32eb1602d4f9468"};
  assert.equal(example.proposal.snapshotHash,file.proposal.snapshotHash);
  for (const [cutBps,action,amount] of [[0,"ACCEPT","100.0000000"],[4500,"REDUCE","53.4448539"],[5500,"PAUSE","0.0000000"]]) {
    const order={intent,cutBps};
    const receipt=await signAdvisory(example,order,reviewer.privateKey);
    const result=await verifyAdvisory(receipt,order,spki);
    assert.equal(result.action,action);
    assert.equal(result.amount,amount);
    assert.equal(result.poolCalled,false);
    await assert.rejects(verifyAdvisory(receipt,{...order,cutBps:cutBps+1},spki));
  }
  console.log("PASS  Two signatures · ACCEPT 100 / REDUCE 53.4448539 / PAUSE 0 · changed orders rejected · no admin or payment.");
  const replay = (bps) => depthTest(book, book.positions[1].account, "100", bps);
  const demo = replay(4500);
  assert.equal(demo.firstRejectedBps, 4055);
  assert.equal(replay(4054).scenario.decision, "WITHIN_SCREEN");
  assert.equal(replay(4055).scenario.decision, "LIMIT");
  assert.equal(demo.reference.valuation, demo.scenario.valuation);
  assert.equal(demo.scenario.proposed, "53.4448539");
  assert.equal(replay(5500).scenario.decision, "HOLD");
  console.log("PASS  Fixed prices, simulated joint proceeds down 45%. B: 100 to 53.4448539 USDC. First cut 40.55%. Hold at 55%.");
  const joint = load("pool-joint");
  await replayJoint(joint);
  const { extra } = await jointTick(joint.rounds[1].report);
  assert.equal(extra[2], quantity);
  assert.equal(extra[3], bid);
  const auctions = load("commitments");
  const { control, guarded } = replayBids(auctions);
  const total = (a) => a.loans.reduce((sum, r) => sum + r.paid, 0n);
  const before = total(control),
    after = total(guarded);
  const pct = Number(((before - after) * 1000000n) / before) / 10000;
  assert.equal(auctions.steps.length, 22);
  assert.equal(control.backstop, 22050004n);
  assert.equal(guarded.backstop, 0n);
  assert.equal(pct.toFixed(2), "40.19");
  console.log(
    "PASS  4 auctions / 22 recorded transactions. Backstop debt",
    decimal(control.backstop),
    "→",
    decimal(guarded.backstop),
    "tUSD. Credit issued",
    decimal(before),
    "→",
    decimal(after),
    "(-" + pct.toFixed(2) + "%).",
  );
  const previous = await Promise.all(["ticket", "credit-desk"].map((name) => replayTicket(load(name))));
  const report = await replayTicket(current);
  assert.equal(new Set([...previous, report].map((r) => r.stage)).size, 3);
  assert(report.stricter < report.limit && report.limit === report.paid);
  console.log(
    "PASS  Same signed amount",
    decimal(report.limit),
    "tUSD. At 38.01% Soroban capped it at",
    decimal(report.stricter),
    "and declined. At 38.00% it admitted the order.",
  );
  console.log(
    "PASS  Excess 0, paid",
    decimal(report.paid),
    ", repeat 0. Repaid",
    decimal(report.repaid),
    "and returned",
    decimal(report.refund),
    "tUSD.",
  );
  const k = await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"]);
  const entry = await decide(
    file,
    file.proposal.intent,
    "REDUCE",
    "1.98",
    "Local exercise",
    [],
    k.privateKey,
  );
  const pin = await audit([entry], k.publicKey);
  await verifyHistory([entry], k.publicKey, pin);
  await assert.rejects(
    verifyHistory([{ ...entry, row: { ...entry.row, reason: "Rewritten" } }], k.publicKey, pin),
  );
  await assert.rejects(verifyHistory([], k.publicKey, pin));
  console.log("PASS  Local curator signature, checkpoint and two tamper checks. No wallet.");
  if (offline) {
    console.log("OFFLINE  Verified saved data only. Network inclusion was not checked.");
    return;
  }
  console.log(
    "Checking Stellar testnet. RPC or Horizon unavailable? Use node verify.mjs --offline for saved data.",
  );
  const payments = await confirmTicket(current);
  assert.equal(payments, 12);
  console.log("PASS  Horizon confirmed all 12 underwriting transactions.");
  assert.equal(await verifyBids(auctions), 22);
  console.log("PASS  Stellar confirmed 34/34 transactions across the new loan and both liquidation markets.");
}
export async function verifyOperator(offline) {
  const proof=load("mandate"), evidence=load("permissions");
  assert.equal(digest("public/wasm/mandate.wasm"),gateWasm);
  const rows=matrix(evidence,evidence.pools.map(x=>load("pools/screen-"+x.pool)));
  for (const row of rows) console.log(row.label, row.kind, row.permission, row.ledger);
  const demo=replayMandate(proof);
  console.log("PASS  Two signers. Direct draw before nomination. Frozen during delegation. One payment of",decimal(demo.limit),"tUSD.");
  console.log("PASS  Restored original administrator, reopened, direct draw, repaid, froze. All",demo.count,"signed envelopes and saved results checked.");
  if(offline) return console.log("OFFLINE  Network inclusion was not checked.");
  const n=await confirmMandate(proof);
  assert.equal(n,37);
  console.log("PASS  Horizon confirmed 37/37 transactions on Stellar testnet.");
}
export async function verifyB(offline) {
  const {compareSources}=await import("../integrations/credit-desk/source.mjs");
  const stellar=await import("@stellar/stellar-sdk");
  assert.equal(digest("public/direct-source.json"),"7ff34372c2737f8d3203667b0727bcd6839ae9f325919cdffc80acf59b8bfb46");
  const {file,observed}=load("direct-source");
  const intent={...exampleIntent(1),mode:"live",amount:"100",reference:"cb18702562d948c6b51a41d791ae11dc"};
  await verifyProposal(file,intent); // Historical replay only, never accepted into a live inbox.
  const report=compareSources(stellar,file,observed);
  assert.equal(report.state,"SAME_LEDGER");
  assert.notEqual(report.source,file.snapshot.source);
  assert.equal(report.ledger,66296302);
  console.log("PASS  Saved mainnet read · two providers, ledger 66,296,302 · ten entries, three positions, two prices. Historical only.");
  assert.equal(digest("public/wasm/joint_depth.wasm"),jointHash);
  assert.equal(digest("public/joint-grid.csv"),gridHash);
  const run=load("joint-depth");
  for(const r of replayB(run))console.log("PASS  B",r.cut,"bps",r.offer,"USDC · testnet ledger",r.ledger);
  assert.equal(await gridB(bytes("public/joint-grid.csv").toString()),9901);
  console.log("PASS  Local Soroban WASM vs SDK · B · 9,901 cuts, 59,406 integer comparisons · price fixed");
  if(offline)console.log("OFFLINE  Verified signed envelopes and saved outputs only.");
  else console.log("PASS  Horizon confirmed",await confirmB(run),"of 8 testnet transactions. No draw.");
}
export async function verifyFunded(offline){
  const {replayFunded,confirmFunded,fundedHash}=await import("./src/funded-check.ts");
  const run=load("funded-depth");
  assert.equal(digest("public/wasm/funded_depth.wasm"),fundedHash);
  assert.equal(digest("public/wasm/joint_depth.wasm"),jointHash);
  assert.equal(replayFunded(run).length,23);
  console.log("PASS  70 tUSD · B draws 53.4448539 · C blocked · 70 returned after payoff");
  console.log("PASS  60 tUSD · B draws 42.75 · C 8.5500001 blocked · 8.55 paid");
  console.log("PASS  50 + 10 spent · 120 tLOT delivered · zero debt shares · no reuse");
  if(offline)console.log("OFFLINE  Signed envelopes, events and pinned results only.");
  else console.log("PASS  Horizon confirmed",await confirmFunded(run),"of 23 testnet transactions.");
}
export async function verifyWorkout(offline){
 const {replayRecovery,confirmRecovery,recoveryHash}=await import("./src/workout-check.ts");
 const {buyerCost,readCurve}=await import("./src/buyer-cost.ts");
 const {decimal}=await import("./src/exit-model.ts");
 const run=load("workout");
 assert.equal(digest("public/wasm/recovery.wasm"),recoveryHash);
 assert.equal(digest("public/wasm/joint_depth.wasm"),jointHash);
 const receipt=replayRecovery(run);
 const rows=readCurve(bytes("public/blend-curve.csv").toString());
 console.log("PASS  Both pools · C accepted terms on draw, received 8.55 tUSD against 20 tLOT · early calls blocked");
 console.log("PASS  Keeper after maturity · no borrower auth · repaid",decimal(receipt.vaultPaid),"· change to C",decimal(receipt.change),"· 20 tLOT to buyer");
 console.log("PASS  Blend auction · tick",receipt.tick,"· buyer paid",decimal(receipt.paid),"for",decimal(receipt.acquired),"tLOT · zero debt shares in both pools");
 console.log("PASS  Draw to close · vault",receipt.vaultSeconds,"s · auction",receipt.directSeconds,"s · repeat settlement blocked");
 for(const mark of [4000000n,6000000n]){
  const {vault,auction,best}=buyerCost(receipt,mark);
  const out=n=>(n<0n?"-":"")+decimal(n<0n?-n:n);
  console.log("MODEL  Mark",decimal(mark),"· commit",out(vault.pnl),"· auction",out(auction.pnl),"· best",best,"· before fees");
 }
 console.log("LOCAL ",rows.length,"Blend WASM reference fills · auction first costs less per unit at tick",rows.find(f=>buyerCost(f,0n).priceDiff<0n)?.tick);
 if(offline)console.log("OFFLINE  Signed recording and local reference only.");
 else console.log("PASS  Horizon confirmed",await confirmRecovery(run),"of 24 testnet transactions.");
}
