// XDR replay complements the SDK's signature, digest and arithmetic checks.
import { readFile } from "node:fs/promises";
import { verifyProposal, proposalResult } from "../sdk/src/proposal.ts";
import { replayPool } from "./src/pool-reader.ts";
import assert from "node:assert/strict";
const [path, expected] = process.argv.slice(2);
const input = JSON.parse(await readFile(path, "utf8"));
const file = input.file ?? input;
const intent = expected ? JSON.parse(await readFile(expected, "utf8")) : file.proposal.intent;
const checked = await verifyProposal(file, intent);
const p = checked.file.proposal;
const sample = replayPool(checked.file.snapshot, intent.shockBps, intent.amount);
assert(sample.book && sample.prices);
const { requested, ...book } = sample.book;
assert.deepEqual(book, p.book);
assert.equal(p.priceAt, sample.prices.at);
assert.deepEqual(proposalResult(p.intent, book), p.result);
console.log(
  "Issuer, snapshot, XDR, routes and calculation verified.",
  checked.state,
  p.ledger,
  p.result.request.proposed,
);
if (!expected) console.log("Archive inspection only. No independent request was provided.");
if (checked.state === "EXPIRED") process.exitCode = 2;
