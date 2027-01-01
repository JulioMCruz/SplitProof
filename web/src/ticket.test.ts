import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { replayTicket, type TicketRun } from "./ticket-proof.ts";
import { ticket } from "./proposal-api.ts";
import { decide, audit, impact, verifyHistory } from "./decision-log.ts";

const fixture = () =>
  JSON.parse(readFileSync(new URL("../public/ticket.json", import.meta.url), "utf8")) as TicketRun;
const keys = async () =>
  (await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"])) as CryptoKeyPair;
test("11 signed testnet calls include one and only one paid loan", async () => {
  const run = fixture();
  const r = await replayTicket(run);
  assert.equal(r.paid, 19823040n);
  assert.equal(r.limit, r.paid);
  assert.equal(r.refund, 48969057n);
  assert(r.repaid >= r.paid);
});
test("bound terms, issuer, proposal, maximum and borrower calls cannot be substituted", async () => {
  for (const edit of [
    (r: TicketRun) => (r.ticket.maximum = "19823041"),
    (r: TicketRun) => (r.ticket.file.proposal.intent.shockBps = 0),
    (r: TicketRun) => (r.ticket.signature = r.votes[0].sig),
    (r: TicketRun) => (r.ticket.terms = "f".repeat(64)),
    (r: TicketRun) => (r.envelopes[7] = r.envelopes[8]),
    (r: TicketRun) => (r.steps[8].preimage = r.steps[7].preimage),
    (r: TicketRun) => (r.steps[7].hash = "b".repeat(64)),
  ]) {
    const r = fixture();
    edit(r);
    await assert.rejects(replayTicket(r));
  }
});
test("testnet endpoint does not accept a chosen ceiling, arbitrary bytes or repeated contracts", async () => {
  for (const q of [
    "stage=invalid",
    "amount=1",
    "stage=A&stage=B",
    "bytes=00",
    "stage=" + fixture().ticket.file.proposal.intent.pool + "&limit=99",
  ]) {
    const r = await ticket(new Request("https://example.org/api/ticket?" + q));
    assert.equal(r.status, 400);
  }
});
test("curator decisions enforce limits and compute cost in seven decimal units", () => {
  const { file } = fixture().ticket;
  assert.throws(() => impact(file, "ACCEPT", "10"));
  assert.throws(() => impact(file, "REDUCE", "1.9823041"));
  assert.throws(() => impact(file, "REDUCE", "1.98230401"));
  assert.throws(() => impact(file, "REJECT", "1"));
  assert.throws(() => impact(file, "REDUCE", "0"));
  assert.equal(impact(file, "REDUCE", "1.982304").interest30d, file.proposal.result.interest30d);
  assert.equal(impact(file, "REJECT", "0").withheld, "10.0000000");
});
test("a signed local decision binds rationale, chain position, account, outcome and reviewer", async () => {
  const { file } = fixture().ticket;
  const { intent } = file.proposal;
  const k = await keys();
  const entry = await decide(file, intent, "REDUCE", "1.98", "Market depth", [], k.privateKey);
  const ok = await audit([entry], k.publicKey);
  assert.deepEqual(await verifyHistory([entry], k.publicKey, ok), ok);
  await assert.rejects(
    verifyHistory([entry], k.publicKey, { ...ok, head: "0".repeat(64) }),
    /Checkpoint mismatch/,
  );
  await assert.rejects(verifyHistory([entry], k.publicKey, { ...ok, count: 2 }), /Incomplete history/);
  await assert.rejects(verifyHistory([], k.publicKey, { head: "", count: 0 }));
  assert.equal(ok.count, 1);
  assert.equal(ok.head.length, 64);
  await assert.rejects(decide(file, intent, "REJECT", "0", " ", [], k.privateKey));
  await assert.rejects(decide(file, intent, "REJECT", "0", "Resubmit", [entry], k.privateKey));
  await assert.rejects(audit([entry, entry], k.publicKey));
  await assert.rejects(audit([entry], (await keys()).publicKey));
  for (const patch of [
    { reason: "different" },
    { index: 2 },
    { action: "REJECT" as const },
    { previous: ok.head },
    { amount: "2.0000000" },
    { interest30d: "0.0000000" },
  ]) {
    await assert.rejects(audit([{ ...entry, row: { ...entry.row, ...patch } }], k.publicKey));
  }
});
test("the installed SDK funded a distinct market and its proof cannot be mixed with another run", async () => {
  const run = JSON.parse(
    readFileSync(new URL("../public/credit-desk.json", import.meta.url), "utf8"),
  ) as TicketRun;
  const prior = fixture();
  const result = await replayTicket(run);
  assert.notEqual(result.stage, (await replayTicket(prior)).stage);
  assert.equal(result.paid, 19823040n);
  assert.equal(result.repaid, 19823041n);
  assert.equal(result.refund, 48969057n);
  await assert.rejects(replayTicket({ ...run, ticket: prior.ticket }));
});
test("contract admission fixtures are the original public testnet inputs", () => {
  const { ticket, votes } = fixture();
  const check = (name: string, data: Buffer) =>
    assert.deepEqual(
      readFileSync(new URL("../../contracts/committed/tests/fixtures/" + name + ".bin", import.meta.url)),
      data,
    );
  check("terms", Buffer.from(votes[0].terms, "base64"));
  check("proposal", Buffer.from(ticket.proposal, "hex"));
  check("signature", Buffer.from(ticket.signature, "base64"));
  check(
    "votes",
    Buffer.concat(votes.flatMap((v) => [Buffer.from(v.key, "hex"), Buffer.from(v.sig, "base64")])),
  );
});
