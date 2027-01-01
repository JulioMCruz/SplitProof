// Optional Node adapter. The caller controls the signing function.
// Fixed to Stellar TESTNET and the supported SplitProof demo market.
import {
  Address,
  Contract,
  Keypair,
  Networks,
  StrKey,
  TransactionBuilder,
  rpc,
  scValToNative,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";
import { checkTicket, underwriteWasm } from "../dist/ticket.js";
import { units, decimal } from "../dist/exit-model.js";

const hex = (b) => Buffer.from(b).toString("hex");
const bytes = (h) => nativeToScVal(Buffer.from(h, "hex"));
const need = (ok, reason) => {
  if (!ok) throw Error(reason);
};
const rpcUrl = "https://soroban-testnet.stellar.org";
const networkPassphrase = Networks.TESTNET;
const token = "d88e31100355739f65bba6519ddea060fc850a483f477f9d09797c8402baeead";
const blend = "a41fc53d6753b6c04eb15b021c55052366a4c8e0e21bc72700f461264ec1350e";

function request(t, p) {
  need(p?.network === "testnet", "TESTNET_ONLY");
  need(
    t?.network === "testnet" &&
      t.signature &&
      t.file?.proposal &&
      t.proposal === p.proposalHash &&
      /^[a-f0-9]{64}$/.test(p.proposalHash),
    "SIGNED_TICKET_REQUIRED",
  );
  need(
    [p.stage, p.pool, p.asset].every((x) => typeof x === "string" && StrKey.isValidContract(x)) &&
      [p.lender, p.borrower].every((x) => typeof x === "string" && StrKey.isValidEd25519PublicKey(x)),
    "MISSING_ORDER_CONTEXT",
  );
  need(
    typeof p.amount === "string" && /^\d{1,12}(\.\d{1,7})?$/.test(p.amount) && units(p.amount) > 0n,
    "INVALID_AMOUNT",
  );
}
// Offline inspection never creates a transaction or marks a ticket spendable.
export async function inspectTestnet(ticket, order, termsXdr) {
  const t = structuredClone(ticket),
    p = structuredClone(order);
  request(t, p);
  const terms = xdr.ScVal.fromXDR(termsXdr, "base64");
  const a = scValToNative(terms);
  const digest = createHash("sha256").update(terms.toXDR()).digest("hex");
  const ceiling = await checkTicket(t, digest);
  need(
    a.stage === p.stage &&
      a.pool === p.pool &&
      a.usd === p.asset &&
      a.people.first === p.borrower &&
      a.people.lender === p.lender &&
      a.protected &&
      a.budget === 48969057n &&
      a.quantity === 1376988n,
    "ORDER_MISMATCH",
  );
  need(units(p.amount) <= ceiling, "ABOVE_CEILING");
  return {
    state: "INSPECTED_ONLY",
    proposal: t.proposal,
    maximum: decimal(ceiling),
    expiryLedger: a.expires,
    stock: a.stock,
  };
}
async function code(server, id) {
  const { val } = await server.getContractData(id, xdr.ScVal.scvLedgerKeyContractInstance());
  return hex(val.contractData.val.instance.executable.wasmHash.value);
}
function checkedCall(node, address, method, count) {
  const f = node.function;
  need(
    f.type === "sorobanAuthorizedFunctionTypeContractFn" &&
      Address.fromScAddress(f.contractFn.contractAddress).toString() === address &&
      String(f.contractFn.functionName) === method &&
      node.subInvocations.length === count,
    "UNEXPECTED_AUTH_TREE",
  );
  return f.contractFn.args.map((v) => scValToNative(v));
}
function checkPrepared(tx, expected, p, stock, n) {
  const [op] = tx.operations;
  need(
    tx.networkPassphrase === networkPassphrase &&
      tx.source === p.borrower &&
      BigInt(tx.fee) <= 10000000n &&
      tx.operations.length === 1 &&
      !op.source &&
      op.type === "invokeHostFunction" &&
      op.func.toXDR("base64") === expected.func.toXDR("base64"),
    "UNEXPECTED_TRANSACTION",
  );
  const [entry] = op.auth ?? [];
  need(
    op.auth?.length === 1 && entry.credentials.type === "sorobanCredentialsSourceAccount",
    "UNEXPECTED_SIGNER",
  );
  const root = entry.rootInvocation;
  checkedCall(root, p.stage, "execute", 1);
  need(
    root.function.contractFn.toXDR("base64") === expected.func.invokeContract.toXDR("base64"),
    "UNEXPECTED_ROOT",
  );
  const submit = root.subInvocations[0];
  const a = checkedCall(submit, p.pool, "submit", 1);
  const [collateral, debt] = a[3];
  need(
    a.length === 4 &&
      a.slice(0, 3).every((x) => x === p.borrower) &&
      a[3].length === 2 &&
      collateral.address === stock &&
      collateral.request_type === 2 &&
      collateral.amount === 688494n &&
      debt.address === p.asset &&
      debt.request_type === 4 &&
      debt.amount === n,
    "UNEXPECTED_POOL_REQUEST",
  );
  const move = checkedCall(submit.subInvocations[0], stock, "transfer", 0);
  need(
    move.length === 3 && move[0] === p.borrower && move[1] === p.pool && move[2] === 688494n,
    "UNEXPECTED_TRANSFER",
  );
}
// Only this function reaches a signer. No automatic retry on unknown submission.
export async function executeTestnet(ticket, order, sign) {
  const t = structuredClone(ticket),
    p = structuredClone(order);
  request(t, p);
  const server = new rpc.Server(rpcUrl, { timeout: 12000 });
  need((await server.getNetwork()).passphrase === networkPassphrase, "WRONG_NETWORK");
  const [stageHash, poolHash, assetHash] = await Promise.all(
    [p.stage, p.pool, p.asset].map((id) => code(server, id)),
  );
  need(stageHash === underwriteWasm && poolHash === blend && assetHash === token, "UNKNOWN_PROGRAM");
  const market = new Contract(p.stage);
  const build = async (op) =>
    new TransactionBuilder(await server.getAccount(p.borrower), { fee: "100000", networkPassphrase })
      .addOperation(op)
      .setTimeout(40)
      .build();
  const sim = async (tx) => {
    const r = await server.simulateTransaction(tx);
    need(rpc.Api.isSimulationSuccess(r) && r.result && !r.restorePreamble, "SIMULATION_UNAVAILABLE");
    return r;
  };
  const state = await sim(await build(market.call("terms")));
  const checked = await inspectTestnet(t, p, state.result.retval.toXDR("base64"));
  need((await code(server, checked.stock)) === token, "UNKNOWN_COLLATERAL");
  const n = units(p.amount);
  const op = market.call("execute", bytes(t.proposal), nativeToScVal(n, { type: "i128" }));
  const draft = await build(op);
  const preview = await sim(draft);
  const paid = scValToNative(preview.result.retval);
  need(paid === n, paid === -2n ? "ALREADY_USED" : "DRAW_DENIED");
  need(preview.latestLedger + 10 < checked.expiryLedger, "WINDOW_CLOSED");
  const tx = rpc.assembleTransaction(draft, preview).build();
  checkPrepared(tx, draft.operations[0], p, checked.stock, n);
  const hash = hex(tx.hash());
  const signed = await sign(tx);
  need(
    hex(signed.hash()) === hash &&
      signed.signatures.length === 1 &&
      Keypair.fromPublicKey(p.borrower).verify(tx.hash(), signed.signatures[0].signature),
    "WRONG_WALLET_RESPONSE",
  );
  const submitted = await server.sendTransaction(signed);
  need(
    submitted.hash === hash && ["PENDING", "DUPLICATE"].includes(submitted.status),
    "CHECK_TRANSACTION " + hash,
  );
  const result = await server.pollTransaction(hash, { attempts: 25 });
  need(
    result.status === "SUCCESS" && result.returnValue && scValToNative(result.returnValue) === n,
    "CHECK_TRANSACTION " + hash,
  );
  return {
    state: "PAID_TESTNET",
    ledger: result.ledger,
    hash,
    value: n,
    paid: decimal(n),
    proposal: t.proposal,
  };
}
