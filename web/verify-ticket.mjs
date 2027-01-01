import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { ticketWasm } from "./src/ticket.ts";
import { replayTicket, confirmTicket } from "./src/ticket-proof.ts";
import { patiently } from "./src/stage.ts";
const path = process.argv.includes("--sdk") ? "public/credit-desk.json" : "public/ticket.json";
const capture = process.argv.indexOf("--capture");
const run = JSON.parse(await readFile(capture > 0 ? process.argv[capture + 1] : path, "utf8"));
assert.equal(
  createHash("sha256")
    .update(await readFile("public/wasm/ticket.wasm"))
    .digest("hex"),
  ticketWasm,
);
if (capture > 0) {
  assert(!process.argv.includes("--offline"));
  run.envelopes = await Promise.all(
    run.steps.map(({ hash }) =>
      patiently(async () => {
        assert.match(hash, /^[0-9a-f]{64}$/);
        const response = await fetch("https://horizon-testnet.stellar.org/transactions/" + hash, {
          signal: AbortSignal.timeout(16000),
        });
        assert(response.ok);
        return (await response.json()).envelope_xdr;
      }),
    ),
  );
}
const { stage, terms, limit, paid, repaid, refund } = await replayTicket(run);
console.log({ stage, terms, limit, paid, repaid, refund });
console.log("Signed testnet inputs and recorded outcomes match. Excess and replay paid zero.");
if (!process.argv.includes("--offline")) {
  const count = await confirmTicket(run);
  assert.equal(count, 11);
  console.log(count, "transactions matched Horizon, including result hashes and return values");
  if (capture > 0) await writeFile(path, JSON.stringify(run, null, 2) + "\n");
}
