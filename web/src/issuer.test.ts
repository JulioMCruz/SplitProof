// The approval that an issuer signs, without the network. BENJI's contract and its issuer's account are
// the real ones, from the copy that the tests of the contracts use. The answers are made up here, in the
// shape in which the main network gives them.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Networks, type Transaction, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { BENJI, Problem, approval, asked, lab, type Server } from "./issuer.ts";

const COPY = new URL("../../contracts/oracle/tests/data/mainnet.json", import.meta.url);
const copy: { key: string; entry: { data: any } }[] = JSON.parse(readFileSync(COPY, "utf8")).ledger_entries;
const ISSUER = BENJI.split(":")[1]!;
const CONTRACT = "CCDSDPD7FXB74PFB2SYCHGQRWLXQRYRTQSPCVSRJ7FAOLOUGWEYAXQ7A";
const VAULT = "CDBZBQWY4ALKMPLHC6UCXQP33RSDHKCBDGWIJTGTLZ6VUPZAX6B2VFLG";
const OTHER = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO";
const WHAT = { vault: VAULT, asset: BENJI };

type Made = {
  admin?: string;
  approved?: boolean;
  /** Shares in the vault before and after. Without the first one the vault never held any. */
  before?: number;
  after?: number;
  /** Something else that the answer would sign, write or change. */
  signs?: object[];
  writes?: string;
  changes?: string;
  refuses?: "undo";
};

const line = (holder: string): Record<string, any> => ({
  contract_data: {
    contract: CONTRACT,
    key: { vec: [{ symbol: "Balance" }, { address: holder }] },
    durability: "persistent",
  },
});
const holds = (shares: number, authorized: boolean) =>
  xdr.LedgerEntry.fromJson({
    last_modified_ledger_seq: 0,
    data: {
      contract_data: {
        ext: "v0",
        ...line(VAULT).contract_data,
        val: {
          map: [
            { key: { symbol: "amount" }, val: { i128: String(shares * 10_000_000) } },
            { key: { symbol: "authorized" }, val: { bool: authorized } },
            { key: { symbol: "clawback" }, val: { bool: true } },
          ],
        },
      },
    },
    ext: "v0",
  }).toXDR("base64");

/** What the network says about `set_authorized`. */
function change(args: any[], made: Made): rpc.Api.RawSimulateTransactionResponse {
  const contract_fn = { contract_address: CONTRACT, function_name: "set_authorized", args };
  const signed = xdr.SorobanAuthorizationEntry.fromJson({
    credentials: "source_account",
    root_invocation: { function: { contract_fn }, sub_invocations: (made.signs ?? []) as any },
  });
  const key = (holder: string) => xdr.LedgerKey.fromJson(line(holder));
  const read_write = [VAULT, ...(made.writes ? [made.writes] : [])].map(line);
  const data = xdr.SorobanTransactionData.fromJson({
    ext: "v0",
    resources: { footprint: { read_only: [], read_write }, instructions: 1, disk_read_bytes: 1, write_bytes: 1 },
    resource_fee: "440648",
  });
  const { before, after = before ?? 0 } = made;
  const was = before === undefined ? null : holds(before, Boolean(made.approved));
  const now = holds(after, args[1].bool);
  return {
    id: "1",
    latestLedger: 7,
    minResourceFee: "440648",
    transactionData: data.toXDR("base64"),
    results: [{ auth: [signed.toXDR("base64")], xdr: xdr.ScVal.scvVoid().toXDR("base64") }],
    stateChanges: [VAULT, ...(made.changes ? [made.changes] : [])].map((holder) => ({
      type: 1,
      key: key(holder).toXDR("base64"),
      before: was,
      after: now,
    })),
  };
}

function network(made: Made = {}): Server {
  const says = (value: unknown, type?: "string" | "address"): rpc.Api.RawSimulateTransactionResponse => ({
    id: "1",
    latestLedger: 7,
    minResourceFee: "1",
    transactionData: xdr.SorobanTransactionData.fromJson({
      ext: "v0",
      resources: { footprint: { read_only: [], read_write: [] }, instructions: 1, disk_read_bytes: 0, write_bytes: 0 },
      resource_fee: "1",
    }).toXDR("base64"),
    results: [{ auth: [], xdr: nativeToScVal(value, type ? { type } : undefined).toXDR("base64") }],
  });
  return {
    async _getLedgerEntries(...keys) {
      const wanted = keys.map((key) => key.toXDR("base64"));
      const found = copy.filter(({ key }) => wanted.includes(key));
      const xdrOf = (data: any) => xdr.LedgerEntryData.fromJson(data).toXDR("base64");
      return { latestLedger: 7, entries: found.map(({ key, entry }) => ({ key, xdr: xdrOf(entry.data) })) };
    },
    async simulateTransaction(tx) {
      const { function_name, args } = called(tx as Transaction);
      const refused = made.refuses === "undo" && args[1]?.bool === false;
      const answers: Record<string, () => rpc.Api.RawSimulateTransactionResponse> = {
        name: () => says(BENJI, "string"),
        admin: () => says(made.admin ?? ISSUER, "address"),
        authorized: () => says(made.approved ?? false),
        set_authorized: () =>
          refused ? { id: "1", latestLedger: 7, error: "HostError: Error(Contract, #5)" } : change(args, made),
      };
      return rpc.parseRawSimulation(answers[function_name]!());
    },
  };
}

/** The one call in a transaction. */
function called(tx: Transaction): { contract_address: string; function_name: string; args: any[] } {
  assert.equal(tx.operations.length, 1);
  const operation = tx.operations[0]!;
  assert.equal(operation.type, "invokeHostFunction");
  return (operation as unknown as { func: xdr.HostFunction }).func.toJson()!["invoke_contract" as never];
}
const unpack = (text: string) => TransactionBuilder.fromXDR(text, Networks.PUBLIC) as Transaction;
const silent: Server = {
  _getLedgerEntries: () => Promise.reject(new Error("fetch failed")),
  simulateTransaction: () => Promise.reject(new Error("fetch failed")),
};

test("builds the approval and nothing else, without a signature", async () => {
  const found = await approval(WHAT, [network()]);
  assert.deepEqual([found.name, found.contract, found.admin], [BENJI, CONTRACT, ISSUER]);
  // The real account asks for signatures with a weight of 2.
  assert.deepEqual([found.approved, found.exists, found.weight], [false, false, 2]);
  assert.deepEqual(found.approve!.after, { shares: 0, approved: true, canBeTakenBack: true });
  assert.equal(found.approve!.fee, 0.0540648);

  const tx = unpack(found.approve!.xdr);
  assert.equal(tx.signatures.length, 0);
  assert.equal(tx.source, ISSUER);
  assert.deepEqual(called(tx), {
    contract_address: CONTRACT,
    function_name: "set_authorized",
    args: [{ address: VAULT }, { bool: true }],
  });
  assert.deepEqual(called(unpack(found.undo!.xdr)).args, [{ address: VAULT }, { bool: false }]);
});

test("a vault that is approved already only gets the way back, and keeps its shares", async () => {
  const found = await approval(WHAT, [network({ approved: true, before: 5 })]);
  assert.equal(found.approve, null);
  assert.deepEqual(found.undo!.after, { shares: 5, approved: false, canBeTakenBack: true });
});

test("a fund whose issuer cannot take an approval back says so", async () => {
  const found = await approval(WHAT, [network({ refuses: "undo" })]);
  assert.ok(found.approve);
  assert.equal(found.undo, null);
});

test("gives nothing to sign when the answer would do more", async () => {
  const contract_fn = { contract_address: CONTRACT, function_name: "mint", args: [] };
  const more: Made[] = [
    { signs: [{ function: { contract_fn }, sub_invocations: [] }] },
    { writes: OTHER },
    { changes: OTHER },
    { before: 5, after: 4 },
    { after: 1 },
  ];
  for (const made of more) {
    await assert.rejects(approval(WHAT, [network(made)]), /more than this one approval/, JSON.stringify(made));
  }
});

test("says in plain words what is in the way", async () => {
  const other = { ...WHAT, asset: `NOPE:${ISSUER}` };
  await assert.rejects(approval(other, [network()]), /NOPE has no contract .* yet/);
  await assert.rejects(approval(WHAT, [network({ admin: OTHER })]), new RegExp(`The contract ${OTHER} decides`));
  await assert.rejects(approval(WHAT, [silent, silent]), /did not answer/);
  // The second server is there for when the first one is not.
  assert.equal((await approval(WHAT, [silent, network()])).name, BENJI);
});

test("takes a vault and a fund in any order", () => {
  const fund = `ABC:${ISSUER}`;
  assert.deepEqual(asked([], WHAT), WHAT);
  assert.deepEqual(asked([fund, OTHER], WHAT), { vault: OTHER, asset: fund });
  assert.deepEqual(asked([OTHER], WHAT), { vault: OTHER, asset: BENJI });
  for (const word of ["BENJI", ISSUER, `${VAULT}A`, `${BENJI}:1`, "ABC:DEF"]) {
    assert.throws(() => asked([word], WHAT), Problem, word);
  }
});

test("writes a link as Stellar Lab does", () => {
  const network =
    "id=mainnet&label=Mainnet&horizonUrl=https:////horizon.stellar.org&rpcUrl=" +
    "&passphrase=Public%20Global%20Stellar%20Network%20/;%20September%202015";
  assert.equal(lab("AAAA/b+c="), `https://lab.stellar.org/xdr/view?$=network$${network};&xdr$blob=AAAA//b+c=;;`);
});
