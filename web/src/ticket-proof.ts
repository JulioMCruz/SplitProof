import {
  Address,
  Keypair,
  Networks,
  TransactionBuilder,
  scValToNative,
  xdr,
  hash,
} from "@stellar/stellar-sdk";
import { checkVotes, payment, type BidRun, type Terms } from "./committed-proof.ts";
import { check } from "./late-check.ts";
import { confirmedCall, readEvents } from "./policy-receipts.ts";
import { checkTicket, ticketWasm, type TestTicket } from "./ticket.ts";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { replayPool, type Observation } from "./pool-reader.ts";
import { canonical } from "./report-codec.ts";

const hex = (v: Uint8Array) => Array.from(v, (b) => b.toString(16).padStart(2, "0")).join("");
const from64 = (s: string) => Uint8Array.from(atob(s), (b) => b.charCodeAt(0));
const methods = "upload create seed post certify admit execute execute execute repay release".split(" ");
const labels =
  "upload guarded-create guarded-seed guarded-post guarded-certify guarded-admit guarded-excess guarded-paid guarded-duplicate guarded-repay guarded-release".split(
    " ",
  );
export type TicketRun = BidRun & { ticket: TestTicket; envelopes: string[] };
export async function replayTicket(run: TicketRun) {
  const { steps: s, ticket: t, envelopes } = run;
  check(
    run.network === "testnet" &&
      run.digest === ticketWasm &&
      s.length === 11 &&
      new Set(s.map((x) => x.hash)).size === 11 &&
      envelopes.length === 11,
    "testnet recording",
  );
  const raw = s.map((r, i) => {
    check(
      r.label === labels[i] &&
        r.ledger > 0 &&
        r.time > 0 &&
        (!i || (s[i - 1].ledger < r.ledger && s[i - 1].time < r.time)),
      "ledger order",
    );
    return xdr.InvokeHostFunctionSuccessPreImage.fromXDR(r.preimage, "base64").returnValue;
  });
  const v = raw.map((x) => scValToNative(x));
  const a: Terms = v[3],
    { stage, stock, usd, pool, people } = a,
    { lender, first, maker } = people;
  const terms = hex(hash(raw[3].toXDR()));
  const n = await checkTicket(t, terms);
  const p = t.file.proposal;
  const obs = replayPool(t.file.snapshot as Observation, p.intent.shockBps, p.intent.amount);
  if (!obs.book || !obs.prices) throw Error("Missing account book");
  const { requested: _, ...book } = obs.book;
  check(canonical(book) === canonical(p.book) && obs.prices.at === p.priceAt, "price and routes");
  check(
    hex(v[0]) === ticketWasm &&
      v[1] === stage &&
      v[2].stage === stage &&
      v[2].pool === pool &&
      v[2].budget === 0n &&
      a.protected &&
      a.budget === 48969057n &&
      a.quantity === 1376988n &&
      a.expires === s[3].ledger + 36 &&
      a.backstop === deployment.backstop,
    "funded market",
  );
  checkVotes(run, s[3], stage, s[4]);
  check(
    v[4] === 41868543n &&
      v[5].maximum === n &&
      hex(v[5].terms) === terms &&
      hex(v[5].proposal) === t.proposal,
    "certified ticket",
  );
  check(v[6] === -1n && v[7] === n && v[8] === -2n && s[7].ledger + 10 < a.expires, "outcomes");
  for (const j of [6, 8]) check(readEvents(s[j].preimage).length === 0, "denied without transfer");
  check(v[9] >= n && v[9] < 22000000n && v[10] === a.budget && s[10].ledger >= a.expires, "repay and refund");
  payment(s[3], usd, maker, stage, a.budget);
  payment(s[7], stock, first, pool, a.quantity / 2n);
  payment(s[7], usd, pool, first, n);
  payment(s[9], usd, first, pool, 22000000n);
  payment(s[9], usd, pool, first, 22000000n - v[9]);
  payment(s[9], stock, pool, first, a.quantity / 2n);
  payment(s[10], usd, stage, maker, a.budget);
  const sources = [lender, lender, lender, maker, lender, lender, first, first, first, first, maker];
  // Verify signed inputs offline. Only a ledger lookup confirms inclusion and outputs.
  envelopes.forEach((encoded, i) => {
    const tx = TransactionBuilder.fromXDR(encoded, Networks.TESTNET);
    const source = sources[i];
    check(
      "source" in tx &&
        tx.source === source &&
        hex(tx.hash()) === s[i].hash &&
        tx.signatures.length === 1 &&
        Keypair.fromPublicKey(source).verify(tx.hash(), tx.signatures[0].signature),
      "transaction signature",
    );
    const op = tx.operations[0];
    if (tx.operations.length !== 1 || op.type !== "invokeHostFunction" || op.source)
      throw Error("Unexpected operation");
    const f = op.func;
    if (i === 0) {
      if (f.type !== "hostFunctionTypeUploadContractWasm") throw Error("No upload");
      check(hex(hash(f.wasm)) === ticketWasm, "upload digest");
      return;
    }
    if (i === 1) {
      if (f.type !== "hostFunctionTypeCreateContractV2") throw Error("No deployment");
      const { constructorArgs, executable } = f.createContractV2;
      const args = constructorArgs.map((x) => scValToNative(x)),
        h = deployment.wasm;
      check(
        executable.type === "contractExecutableWasm" &&
          hex(executable.wasmHash.value) === ticketWasm &&
          canonical(args[0]) === canonical(people) &&
          hex(args[1]) === h.share_token &&
          hex(args[2]) === h.blend_pool_v2 &&
          hex(args[3]) === h.demo_feed &&
          args[4] === deployment.backstop &&
          args[5] === true,
        "deployment",
      );
      return;
    }
    if (f.type !== "hostFunctionTypeInvokeContract") throw Error("No invocation");
    const c = f.invokeContract,
      args = c.args.map((x) => scValToNative(x));
    check(
      Address.fromScAddress(c.contractAddress).toString() === stage &&
        c.functionName.toString() === methods[i],
      "called method",
    );
    if (i === 4)
      check(
        args.length === 2 &&
          run.votes.every((v, k) => hex(args[k].key) === v.key && hex(args[k].sig) === hex(from64(v.sig))),
        "votes",
      );
    else if (i === 5)
      check(
        args.length === 3 &&
          hex(args[0]) === t.proposal &&
          args[1] === n &&
          hex(args[2]) === hex(from64(t.signature)),
        "lender mandate",
      );
    else if (i >= 6 && i <= 8)
      check(
        args.length === 2 && hex(args[0]) === t.proposal && args[1] === (i === 6 ? n + 1n : n),
        "borrower amount",
      );
    else if (i === 9) check(args.length === 2 && args[0] === first && args[1] === 22000000n, "repayment");
    else if (i === 3) check(args.length === 2 && args[0] === a.budget && args[1] === 36, "posted funds");
    else check(args.length === 0, "empty arguments");
  });
  return {
    sources,
    stage,
    terms,
    limit: n,
    paid: v[7] as bigint,
    repaid: v[9] as bigint,
    refund: v[10] as bigint,
  };
}
export async function confirmTicket(run: TicketRun, update?: (count: number) => void) {
  const { sources } = await replayTicket(run);
  let count = 0;
  for (let j = 0; j < 11; j += 3)
    await Promise.all(
      run.steps.slice(j, j + 3).map(async (s, k) => {
        await confirmedCall(s, sources[j + k]);
        count++;
        update?.(count);
      }),
    );
  return count;
}
