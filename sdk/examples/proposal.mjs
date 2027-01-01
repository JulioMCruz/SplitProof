// Node 24, no wallet or private key file. With --file the issuer check is offline.
import { SplitProof } from "@splitproof/sdk";
import { readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
const args = process.argv.slice(2);
const arg = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const path = arg("--file"),
  out = arg("--out");
const record = path ? JSON.parse(await readFile(path, "utf8")) : null;
const stored = record?.file ?? record;
const intent = arg("--intent")
  ? JSON.parse(await readFile(arg("--intent"), "utf8"))
  : {
      ...SplitProof.exampleIntent(args.includes("--b") ? 1 : 0),
      mode: args.includes("--live") ? "live" : "example",
      reference: arg("--reference") ?? stored?.proposal.intent.reference ?? randomBytes(16).toString("hex"),
    };
const checked = stored
  ? await SplitProof.verifyProposal(stored, intent)
  : await SplitProof.fetchProposal(intent);
const { file, state } = checked;
const p = file.proposal;
if (record?.receipt) {
  if (!arg("--reviewer")) throw Error("Pin the expected reviewer public JWK independently with --reviewer");
  const jwk = JSON.parse(await readFile(arg("--reviewer"), "utf8"));
  const publicKey = await crypto.subtle.importKey("jwk", jwk, "Ed25519", false, ["verify"]);
  await SplitProof.verifyReview(file, intent, record.receipt, publicKey);
  console.log("Reviewer signature verified against the supplied public key.");
}
if (args.includes("--demo-review")) {
  const pair = await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"]);
  const receipt = await SplitProof.signReview(file, intent, pair.privateKey);
  await SplitProof.verifyReview(file, intent, receipt, pair.publicKey);
  console.log("Simulated reviewer verified. No third party or wallet involved.");
}
if (out) await writeFile(out, JSON.stringify(file, null, 2) + "\n", { flag: "wx" });
console.log(
  JSON.stringify(
    {
      state,
      issuer: p.issuer,
      ledger: p.ledger,
      reference: p.intent.reference,
      snapshotHash: p.snapshotHash,
      expiresAt: p.expiresAt,
      advisoryOnly: p.advisoryOnly,
      request: p.result.request,
      interest30d: p.result.interest30d,
    },
    null,
    2,
  ),
);
if (state === "EXPIRED") process.exitCode = 2;
