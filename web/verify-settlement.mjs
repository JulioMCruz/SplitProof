import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { rpc, Address, scValToNative } from "@stellar/stellar-sdk";
import { summarize } from "./blend-book.mjs";
import { trialWasm, replayTrial, verifyTrial, bid, quantity } from "./src/settlement.ts";
import { decimal } from "./src/exit-model.ts";
import { jointTick } from "./src/joint-tick.ts";
import { replayJoint } from "./src/joint-receipts.ts";
const json = async (name) => JSON.parse(await readFile(new URL(name, import.meta.url)));
const data = await json("public/blend-book.json");
const control = summarize(data);
assert.deepEqual(control, await json("src/observed-book.json"));
assert.equal(control.ledger, control.quoteLedger);
assert(data.quotes.every((q) => q.paths.every((p) => p.path.length === 0)));
assert.equal(control.covers, true);
console.log(
  "Mainnet",
  control.ledger,
  control.accounts.length,
  "positions",
  control.debt,
  "USDC debt",
  control.separate,
  "separately",
  control.together,
  "together",
);
const joint = await json("public/pool-joint.json");
await replayJoint(joint);
const { extra } = await jointTick(joint.rounds[1].report);
assert.equal(extra[2], quantity);
assert.equal(extra[3], bid);
const bytes = await readFile(new URL("public/wasm/settlement.wasm", import.meta.url));
assert.equal(createHash("sha256").update(bytes).digest("hex"), trialWasm);
const trial = await json("public/settlement.json");
const rows = replayTrial(trial);
assert(rows[1].residual === 0n && rows[0].residual > 20000000n);
console.table(
  rows.map(({ pool, principal, paid, received, residual, seconds }) => ({
    pool,
    principal: decimal(principal),
    poolCash: decimal(paid),
    soldFor: decimal(received),
    backstop: decimal(residual),
    seconds,
  })),
);
if (!process.argv.includes("--offline")) {
  console.log(await verifyTrial(trial), "testnet transactions verified");
  if (process.argv.includes("--events")) {
    // RPC retains a limited event history. Offline snapshots remain usable after expiry.
    const server = new rpc.Server("https://mainnet.sorobanrpc.com");
    for (const a of control.accounts) {
      const r = await server.getTransaction(a.tx);
      assert.equal(r.status, "SUCCESS");
      const ev = data.events.find((e) => e.tx === a.tx && e.user === a.account);
      assert.equal(ev.ledger, r.ledger);
      assert(
        r.events.contractEventsXdr.flat().some((e) => {
          if (!e.contractId || Address.contract(e.contractId.value).toString() !== data.pool) return false;
          const [tag, asset, account] = e.body.v0.topics.map((t) => scValToNative(t));
          return tag === "borrow" && account === a.account && asset === ev.asset;
        }),
      );
      console.log("Mainnet borrow event verified", r.ledger, a.tx);
    }
  }
} else console.log("Offline replay only. Ledger inclusion not checked.");
