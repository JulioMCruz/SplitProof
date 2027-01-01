import { exampleIntent, observationHash, verifyProposal, type ProposalFile } from "./proposal.ts";
import { units } from "./exit-model.ts";
import pin from "./report-key.json" with { type: "json" };
export const underwriteWasm = "b577b3ec71e203f62e14b333c0edd75b0af4ba3059ccbcff87e1572d4945a5ac";
export const ticketWasm = "b7d6593d87ff25b1658fe03fcf0aa2e75d2f64da0853f7ace678fa0f7d5fa370";
export const ticketIntent = (terms: string) => ({
  ...exampleIntent(),
  shockBps: 3800,
  reference: terms.slice(0, 32),
});
export type TestTicket = {
  network: "testnet";
  terms: string;
  proposal: string;
  maximum: string;
  signature: string;
  file: ProposalFile;
};
const raw = (h: string) => {
  if (!/^[a-f0-9]{64}$/.test(h)) throw Error("Expected 32-byte hash");
  return Uint8Array.from(h.match(/../g)!, (b) => parseInt(b, 16));
};
export function ticketBytes(terms: string, proposal: string, n: bigint) {
  if (n <= 0n || n > 35000000n) throw Error("Unsupported limit");
  const b = new Uint8Array(16);
  new DataView(b.buffer).setBigUint64(8, n);
  return new Uint8Array([
    ...new TextEncoder().encode("splitproof.cc/testnet/first/v1\n"),
    ...raw(terms),
    ...raw(proposal),
    ...b,
  ]);
}
const decode = (s: string) => Uint8Array.from(atob(s), (b) => b.charCodeAt(0));
export async function checkTicket(t: TestTicket, expectedTerms: string) {
  const v = await verifyProposal(t.file, ticketIntent(expectedTerms));
  const p = v.file.proposal;
  const h = await observationHash(p);
  const n = units(p.result.request.proposed);
  if (
    t.network !== "testnet" ||
    t.terms !== expectedTerms ||
    t.proposal !== h ||
    v.state !== "EXAMPLE" ||
    t.maximum !== n.toString()
  )
    throw Error("Ticket mismatch");
  const key = await crypto.subtle.importKey("spki", decode(pin.spki), "Ed25519", false, ["verify"]);
  if (!(await crypto.subtle.verify("Ed25519", key, decode(t.signature), ticketBytes(expectedTerms, h, n))))
    throw Error("Invalid testnet signature");
  return n;
}
