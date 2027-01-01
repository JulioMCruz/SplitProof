// A separate Node project. No imports from the web app or the SDK source tree.
import { SplitProof } from "@splitproof/sdk";
import { inspectTestnet, executeTestnet } from "@splitproof/sdk/stellar-testnet";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import order from "./order.json" with { type: "json" };
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const [path, history, publicKey, checkpoint] = process.argv.slice(2);
const record = path
  ? read(path)
  : await fetch("https://splitproof.cc/credit-desk.json", { redirect: "error" }).then((r) => {
      if (!r.ok) throw Error("Proof unavailable");
      return r.json();
    });
const { ticket, votes } = record;
const inspect = (t, o = order) => inspectTestnet(t, o, votes[0].terms);
const checked = await inspect(ticket);
assert.equal(checked.state, "INSPECTED_ONLY");
console.log("Archived ticket, no payment authority", checked.maximum, "tUSD");
let prompts = 0;
const neverSign = () => {
  prompts++;
  throw Error("Never sign an archive");
};
const keys = await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"]);
const receipt = await SplitProof.signReview(ticket.file, ticket.file.proposal.intent, keys.privateKey);
for (const t of [ticket.file, receipt, { ...receipt, network: "testnet", wasm: record.digest }]) {
  await assert.rejects(executeTestnet(t, order, neverSign), /SIGNED_TICKET_REQUIRED/);
}
await assert.rejects(inspect(ticket, { ...order, amount: "1.9823041" }), /ABOVE_CEILING/);
await assert.rejects(inspect(ticket, { ...order, borrower: order.lender }), /ORDER_MISMATCH/);
await assert.rejects(inspect(ticket, { ...order, network: "public" }), /TESTNET_ONLY/);
await assert.rejects(inspect({ ...ticket, maximum: "19823041" }));
assert.equal(prompts, 0);
console.log("Blocked 7 invalid inputs. Wallet calls", prompts);
if (history || publicKey || checkpoint) {
  const key = await crypto.subtle.importKey("jwk", read(publicKey), "Ed25519", false, ["verify"]);
  console.log(
    "Verified curator archive",
    await SplitProof.verifyHistory(read(history).entries, key, read(checkpoint)),
  );
}
