import { depthTest } from "./blend-depth.ts";
import { normalizeIntent, observationHash, verifyProposal, type ProposalFile, type ProposalIntent } from "./proposal.ts";
import { canonical } from "./report-codec.ts";
import issuer from "./report-key.json" with { type: "json" };

export type DeskOrder = { intent: ProposalIntent; cutBps: number };
const now = () => Math.floor(Date.now()/1000);
const bytes = (value: unknown) => new TextEncoder().encode("splitproof.cc/advisory/v1\n"+canonical(value));
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
const decode = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const copy = <T>(input:T):T => JSON.parse(JSON.stringify(input));

// The issuer authenticates the original book. Only the reviewer signs the
// liquidity assumption and its consequences. The consumer supplies the order.
async function evaluate(file: ProposalFile, order: DeskOrder, at: number) {
  const intent = normalizeIntent(order.intent);
  if (intent.shockBps !== 0 || !intent.reference) throw Error("Expected fixed price and an order reference");
  const {state,file:checked} = await verifyProposal(file,intent);
  const p = checked.proposal;
  if (state === "EXPIRED" || !Number.isSafeInteger(at) || at < p.issuedAt-5 || at > now()+5 ||
      (state === "CURRENT" && at >= p.expiresAt)) throw Error("Stale order or invalid review time");
  const { scenario } = depthTest(p.book,intent.account,intent.amount,order.cutBps);
  const action = scenario.decision === "HOLD" || scenario.proposed === "0.0000000" ? "PAUSE" as const :
    scenario.decision === "LIMIT" ? "REDUCE" as const : "ACCEPT" as const;
  return {
    kind:"splitproof-advisory-v1" as const, advisoryOnly:true as const, poolCalled:false as const,
    proposalHash:await observationHash(p), reference:intent.reference,
    ledger:p.ledger, mode:intent.mode, reviewedAt:at, expiresAt:p.expiresAt,
    account:intent.account, requested:intent.amount, cutBps:order.cutBps,
    action, amount:scenario.proposed, withheld:scenario.reduction,
    reason:scenario.decision === "WITHIN_SCREEN" ? "WITHIN_LIMITS" : scenario.constrainedBy,
    deficit:scenario.deficit,
  };
}
export type DeskReceipt = {
  file: ProposalFile;
  decision: Awaited<ReturnType<typeof evaluate>>;
  signature: string;
};

export async function signAdvisory(source: ProposalFile, expected: DeskOrder, reviewer: CryptoKey): Promise<DeskReceipt> {
  if (reviewer.type !== "private" || reviewer.extractable || reviewer.algorithm.name !== "Ed25519")
    throw Error("Use a non-exportable Ed25519 reviewer key");
  const file = copy(source);
  const decision = await evaluate(file,copy(expected),now());
  const signature = b64(await crypto.subtle.sign("Ed25519",reviewer,bytes(decision)));
  return {file,decision,signature};
}

// Pin the reviewer out of band. Never read the trust anchor from the receipt.
// Consume reference atomically in the desk's own store after verification.
export async function verifyAdvisory(receipt: DeskReceipt, expected: DeskOrder, trustedSpki: string) {
  const {file,decision,signature} = copy(receipt);
  const order = copy(expected);
  const key = await crypto.subtle.importKey("spki",decode(trustedSpki),"Ed25519",true,["verify"]);
  if (b64(await crypto.subtle.exportKey("spki",key)) === issuer.spki)
    throw Error("Issuer cannot be the reviewer");
  if (!await crypto.subtle.verify("Ed25519",key,decode(signature),bytes(decision)))
    throw Error("Reviewer signature invalid");
  const actual = await evaluate(file,order,decision.reviewedAt);
  if (canonical(actual)!==canonical(decision)) throw Error("Decision does not match this order");
  if (actual.mode === "live" && now() >= actual.expiresAt) throw Error("Proposal expired");
  return actual;
}
