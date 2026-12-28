// Checks the fund's demo from the outside: `npm run verify`. It reads the code, the balances and the
// receipts from Stellar testnet, and compares them with what this repository says about them.
//
// With `make build` before it, it also compares the code on the network with the code in this folder.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { FUND, SHARES, sharesOf } from "./fund.ts";
import { recorded } from "./fund-record.ts";
import { ONE_SHARE, UNIT, patiently, read, server } from "./stage.ts";

const HORIZON = "https://horizon-testnet.stellar.org";
const ROOT = new URL("../../", import.meta.url);

let wrong = 0;
function check(what: string, right: boolean, found = "") {
  if (!right) wrong++;
  console.log(`  ${right ? "ok   " : "WRONG"} ${what}${found && ` (${found})`}`);
}

async function get(path: string) {
  return patiently(async () => {
    const response = await fetch(`${HORIZON}/${path}`, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Stellar answered ${response.status} for ${path}.`);
    return response.json();
  });
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const sha256 = (file: URL) => createHash("sha256").update(readFileSync(file)).digest("hex");

async function instance(contract: string) {
  const key = xdr.ScVal.scvLedgerKeyContractInstance();
  const { val } = await patiently(() => server.getContractData(contract, key));
  if (val.type !== "contractData" || val.contractData.val.type !== "scvContractInstance") {
    throw new Error(`${contract} is not a contract.`);
  }
  return val.contractData.val.instance;
}

/** The hash of the code a contract runs. */
async function code(contract: string): Promise<string> {
  const { executable } = await instance(contract);
  return executable.type === "contractExecutableWasm" ? hex(executable.wasmHash.value) : executable.type;
}

const { contracts, receipts, cases, returned, days } = recorded();
if (!contracts || !receipts || !returned || !days) throw new Error("No run is recorded. See fund-record.ts.");

console.log("The code on testnet");
const running: [what: string, contract: string, name: string, hash: string][] = [
  ["the stage", FUND.stage, "fund_stage", FUND.wasm.fund_stage],
  ["the vault", contracts.vault, "vault", FUND.wasm.vault],
  ["SplitProof", contracts.oracle, "splitproof_oracle", FUND.wasm.splitproof_oracle],
  ["the pool with the vault", contracts.guarded, "", deployment.wasm.blend_pool_v2],
  ["the pool without it", contracts.plain!, "", deployment.wasm.blend_pool_v2],
];
let built = 0;
await Promise.all(running.map(([, contract]) => code(contract))).then((hashes) => {
  for (const [index, [what, contract, name, hash]] of running.entries()) {
    check(`${what}, ${contract}`, hashes[index] === hash, hash.slice(0, 8));
    const file = name ? `target/wasm32v1-none/release/${name}.wasm` : "vendor/blend_pool_v2.wasm";
    const local = new URL(file, ROOT);
    if (!existsSync(local)) continue;
    built++;
    if (sha256(local) !== hash) check(`${file} is the same code`, false, sha256(local).slice(0, 8));
  }
});
console.log(`        ${built} of ${running.length} compared with the files in this folder`);

console.log("\nWho can move the fund's shares");
const issuer = await get(`accounts/${FUND.issuer}`);
const { auth_required, auth_revocable, auth_clawback_enabled } = issuer.flags;
check("tFUND has the switches of BENJI", auth_required && auth_revocable && auth_clawback_enabled);
const keys = issuer.signers.filter(({ weight }: { weight: number }) => weight > 0);
check("no key works for its issuer any more", keys.length === 0, `${keys.length} keys`);
const { storage } = await instance(FUND.token);
const admin = storage?.find(({ key }) => key.toXDR("base64") === ADMIN())?.val;
check("only the stage administers it", admin?.type === "scvAddress" && Address.fromScVal(admin).toString() === FUND.stage);

console.log("\nEach vault holds what its tokens stand for");
const vaults = { "the quiet night": contracts, ...days };
const backing = await Promise.all(
  Object.values(vaults).map(async ({ vault }) => {
    const ask = <T>(method: string): Promise<T> => patiently(() => read(vault, method, []));
    const [hash, held, supply, info, balance] = await Promise.all([
      code(vault),
      ask<bigint>("total_shares"),
      ask<bigint>("total_supply"),
      ask<{ multiplier: bigint }>("share_info"),
      sharesOf(vault),
    ]);
    const covered = info.multiplier * supply <= held * ONE_SHARE;
    const right = hash === FUND.wasm.vault && covered && Number(held) / UNIT === balance;
    return { vault, right, found: `${balance} shares for ${Number(supply) / UNIT} tokens` };
  }),
);
for (const [index, name] of Object.keys(vaults).entries()) {
  const { vault, right, found } = backing[index]!;
  check(`${name}, ${vault}`, right, found);
}

console.log("\nWhat came back to the borrowers");
for (const side of ["plain", "vault"] as const) {
  const account = contracts.borrowers[side]!;
  if (!StrKey.isValidEd25519PublicKey(account)) throw new Error(`${account} is not an account.`);
  const { balances } = await get(`accounts/${account}`);
  const line = balances.find((one: { asset_code?: string; asset_issuer?: string }) =>
    one.asset_code === "tFUND" && one.asset_issuer === FUND.issuer);
  const shares = Number(line?.balance);
  const right = shares === returned[side] && (side === "plain" ? shares === SHARES : shares > SHARES);
  check(`${side === "plain" ? "Blend alone" : "with the vault"}, ${account}`, right, `${line?.balance} shares`);
}

console.log("\nThe receipts");
const hashes = new Set(
  [...Object.values(receipts).flatMap((row) => Object.values(row)), ...Object.values(cases ?? {})]
    .flat()
    .map(({ hash }) => hash),
);
const found = await Promise.all([...hashes].map((hash) => get(`transactions/${hash}`)));
check("every transaction went through", found.every(({ successful }) => successful), `${hashes.size}`);

console.log(wrong ? `\n${wrong} things are wrong.` : "\nEverything matches.");
process.exitCode = wrong ? 1 : 0;

function ADMIN() {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Admin")]).toXDR("base64");
}
