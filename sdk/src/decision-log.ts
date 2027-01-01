import { verifyProposal, observationHash, type ProposalIntent, type ProposalFile } from "./proposal.ts";
import { units, decimal } from "./exit-model.ts";
import { canonical } from "./report-codec.ts";

export type Action = "ACCEPT" | "REDUCE" | "REJECT";
type Row = {
  version: 1;
  proposal: string;
  previous: string;
  index: number;
  at: number;
  reason: string;
  action: Action;
  amount: string;
  withheld: string;
  interest30d: string;
};
export type Entry = { file: ProposalFile; row: Row; signature: string };
const bytes = (row: Row) => new TextEncoder().encode("splitproof.cc/curator-decision/v1\n" + canonical(row));
const now = () => Math.floor(Date.now() / 1000);
export function impact(file: ProposalFile, action: Action, amount: string) {
  const p = file.proposal;
  if (!/^\d{1,12}(\.\d{1,7})?$/.test(amount))
    throw Error("Enter a USDC amount with up to seven decimal places.");
  const n = units(amount),
    want = units(p.intent.amount),
    limit = units(p.result.request.proposed);
  if (n > limit) throw Error("The decision exceeds the signed ceiling.");
  if (action !== (n === 0n ? "REJECT" : n === want ? "ACCEPT" : "REDUCE"))
    throw Error("Use the full request to accept, less to reduce, or zero to reject.");
  const withheld = want - n;
  return {
    action,
    amount: decimal(n),
    withheld: decimal(withheld),
    interest30d: decimal((withheld * BigInt(p.intent.aprBps) * 30n) / 3650000n),
  };
}
const check = (ok: boolean) => {
  if (!ok) throw Error("Decision history failed verification.");
};
function checkTime(file: ProposalFile, at: number, previous?: Entry) {
  const p = file.proposal;
  check(
    Number.isSafeInteger(at) &&
      at >= p.issuedAt - 5 &&
      at <= now() + 5 &&
      at >= (previous?.row.at ?? 0) &&
      (p.intent.mode === "example" || at < p.expiresAt),
  );
}
const previousHash = async (prev?: Entry) =>
  prev ? observationHash({ row: prev.row, signature: prev.signature }) : "0".repeat(64);
export async function decide(
  file: ProposalFile,
  intent: ProposalIntent,
  action: Action,
  amount: string,
  reason: string,
  entries: Entry[],
  key: CryptoKey,
): Promise<Entry> {
  const v = await verifyProposal(file, intent);
  if (v.state === "EXPIRED") throw Error("Proposal expired. Read mainnet again.");
  const proposal = await observationHash(v.file.proposal);
  if (entries.some((x) => x.row.proposal === proposal))
    throw Error("Already recorded. Request another signed proposal.");
  reason = reason.trim();
  if (!reason || reason.length > 240) throw Error("Add a reason in 1–240 characters.");
  const row: Row = {
    version: 1,
    index: entries.length + 1,
    previous: await previousHash(entries.at(-1)),
    proposal,
    at: now(),
    reason,
    ...impact(v.file, action, amount),
  };
  checkTime(v.file, row.at, entries.at(-1));
  const sig = await crypto.subtle.sign("Ed25519", key, bytes(row));
  return { file: v.file, row, signature: btoa(String.fromCharCode(...new Uint8Array(sig))) };
}
// The expected key comes from local custody or a separate operator channel.
// The head and length must be retained externally to detect deletion of a suffix.
export async function audit(entries: Entry[], key: CryptoKey) {
  const seen = new Set<string>();
  let previous: Entry | undefined;
  for (const [i, entry] of entries.entries()) {
    const { file, row, signature } = entry;
    const v = await verifyProposal(file, file.proposal.intent);
    const hash = await observationHash(v.file.proposal);
    check(
      row.version === 1 &&
        row.index === i + 1 &&
        row.previous === (await previousHash(previous)) &&
        hash === row.proposal &&
        !seen.has(hash),
    );
    check(row.reason.trim() === row.reason && row.reason.length >= 1 && row.reason.length <= 240);
    checkTime(v.file, row.at, previous);
    const result = impact(v.file, row.action, row.amount);
    check(
      result.amount === row.amount &&
        result.withheld === row.withheld &&
        result.interest30d === row.interest30d,
    );
    check(
      await crypto.subtle.verify(
        "Ed25519",
        key,
        Uint8Array.from(atob(signature), (s) => s.charCodeAt(0)),
        bytes(row),
      ),
    );
    seen.add(hash);
    previous = entry;
  }
  return { count: entries.length, head: await previousHash(previous) };
}
export async function verifyHistory(
  entries: Entry[],
  trusted: CryptoKey,
  expected: { count: number; head: string },
) {
  const copy = structuredClone(entries);
  const { head, count } = expected;
  if (!Array.isArray(copy) || !copy.length || count !== copy.length) throw Error("Incomplete history");
  const result = await audit(copy, trusted);
  if (result.head !== head) throw Error("Checkpoint mismatch");
  return result;
}
