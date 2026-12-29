// Checks the fund's demo from the outside: `npm run verify`. It reads the code, the balances and the
// receipts from Stellar testnet, and compares them with what this repository says about them.
//
// With `make build` before it, it also compares the code on the network with the code in this folder.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { crashDay, sharesIn } from "./crash-day.ts";
import { DAY, FUND, LENT, SALE, SHARES, SPARE, dollarsOf, ending, sharesOf } from "./fund.ts";
import { recorded } from "./fund-record.ts";
import { RESULTS, type Result } from "./home-words.ts";
import { results, soloBalance } from "./results.ts";
import { ONE_SHARE, UNIT, patiently, read, server } from "./stage.ts";
import { vaultAlone } from "./vault-alone.ts";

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

const { contracts, receipts, cases, returned, days, liquidation, alone, whole } = recorded();
if (!contracts || !receipts || !returned || !days || !liquidation || !alone || !whole) throw new Error("No run is recorded. See fund-record.ts.");

const hit = crashDay();
const solo = vaultAlone();

console.log("The code on testnet");
const running: [what: string, contract: string, name: string, hash: string][] = [
  ["the stage", FUND.stage, "fund_stage", FUND.wasm.fund_stage],
  ["the vault", contracts.vault, "vault", FUND.wasm.vault],
  ["SplitProof", contracts.oracle, "splitproof_oracle", FUND.wasm.splitproof_oracle],
  ["the pool with the vault", contracts.guarded, "", deployment.wasm.blend_pool_v2],
  ["the pool without it", contracts.plain!, "", deployment.wasm.blend_pool_v2],
  ["the pool without it on the day of the dividend", days.dividend!.plain!, "", deployment.wasm.blend_pool_v2],
  ["the pool without it, until the borrower is home", whole.contracts.plain!, "", deployment.wasm.blend_pool_v2],
  ["the pool with the vault, until the borrower is home", whole.contracts.guarded, "", deployment.wasm.blend_pool_v2],
  ["its SplitProof", whole.contracts.oracle, "splitproof_oracle", FUND.wasm.splitproof_oracle],
  ["the pool of the liquidation", liquidation.contracts.guarded, "", deployment.wasm.blend_pool_v2],
  ["its SplitProof", liquidation.contracts.oracle, "splitproof_oracle", FUND.wasm.splitproof_oracle],
  ["the pool of the same crash in Blend alone", alone.contracts.pool, "", deployment.wasm.blend_pool_v2],
  ["the pool of the vault alone", solo.contracts.pool, "", deployment.wasm.blend_pool_v2],
  ["its vault", solo.contracts.vault, "vault", FUND.wasm.vault],
  ["its price that does not wait", solo.contracts.oracle, "demo_vault_price", FUND.wasm.demo_vault_price],
  ["the pool of the crash on the day of a dividend", hit.contracts.pool, "", deployment.wasm.blend_pool_v2],
  ["its vault", hit.contracts.vault, "vault", FUND.wasm.vault],
  ["its SplitProof", hit.contracts.oracle, "splitproof_oracle", FUND.wasm.splitproof_oracle],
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
const vaults = { "the quiet night": contracts, ...days, "the whole day": whole.contracts, "the liquidation": liquidation.contracts };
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

console.log("\nThe day of the dividend, in both pools");
for (const { plain, oracle, guarded } of [days.dividend!, whole.contracts]) {
  const [alone, withIt, feed] = await Promise.all([
    patiently(() => read(plain!, "get_config", [])),
    patiently(() => read(guarded, "get_config", [])),
    patiently(() => read(oracle, "feed", [])),
  ]);
  check("Blend alone reads the feed that SplitProof reads", alone.oracle === feed, feed);
  check("the other pool reads SplitProof", withIt.oracle === oracle, oracle);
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

console.log("\nWhat the page says");
const answers = results({ contracts, days, liquidation, alone, whole });
for (const one of Object.keys(RESULTS) as Result[]) {
  const { right, found } = await answers[one];
  check(`${one}, ${RESULTS[one]}`, right, found);
}

console.log("\nWhat the borrowers have after the day of the dividend");
{
  const { ends, sale, paid } = whole;
  const all = (DAY.shares + paid) * DAY.after;
  check("with SplitProof, every share and the dividend, but for the interest", ends.vault! < all && ends.vault! > all - 1);
  // It lost the dividend, and the liquidator earned a part of what was for sale.
  const earned = DAY.shares * DAY.after - ends.plain!;
  const lost = `the dividend of $${(paid * DAY.after).toFixed(2)}, and $${earned.toFixed(2)} for the liquidator and the interest`;
  check("in Blend alone, less than that", earned > 0 && earned < 0.03 * sale * DAY.after, lost);
  for (const side of ["plain", "vault"] as const) {
    const pool = side === "plain" ? whole.contracts.plain! : whole.contracts.guarded;
    const holder = new Address(whole.contracts.borrowers[side]!).toScVal();
    const { liabilities, collateral } = await patiently(() => read(pool, "get_positions", [holder]));
    const left = Object.keys(liabilities).length + Object.keys(collateral).length;
    check(`${side === "plain" ? "Blend alone" : "with the vault"}, nothing left in the pool`, left === 0);
  }
}

console.log("\nThe same day with the vault alone");
{
  const { oracle, pool, borrower } = solo.contracts;
  const [config, positions, end] = await Promise.all([
    patiently(() => read(pool, "get_config", [])),
    patiently(() => read(pool, "get_positions", [new Address(borrower).toScVal()])),
    soloBalance(solo),
  ]);
  check("the pool reads the price that does not wait", config.oracle === oracle, oracle);
  check("nothing left in the pool", Object.keys(positions.liabilities).length + Object.keys(positions.collateral).length === 0);
  check("more than in Blend alone, and less than with SplitProof", whole.ends.plain! < solo.ends && solo.ends < whole.ends.vault!);
  check(`the borrower, ${borrower}`, end.right, end.found);
}

console.log("\nWhat everybody has after the liquidation");
const now = await ending(liquidation.contracts);
const { borrower, liquidator, lender, vault } = now;
const units = (amount: number) => Math.round(amount * UNIT);
const paid = SALE.dollars - liquidator.dollars;
const got = liquidator.shares - DAY.shares;
const earned = got * DAY.after - paid;
check("the same as when it ended", isDeepStrictEqual(now, liquidation.ending));
check(
  `the liquidator, ${liquidation.contracts.liquidator}`,
  got > 0 && earned > 0 && liquidator.tokens === 0,
  `paid $${paid.toFixed(2)} for ${got.toFixed(2)} shares worth $${(paid + earned).toFixed(2)}`,
);
check(
  `the borrower, ${liquidation.contracts.borrower}`,
  borrower.debts === 0 && borrower.collaterals === 0 && borrower.tokens === 0,
  `owes nothing, paid the other $${(SPARE + DAY.loan - borrower.dollars).toFixed(2)}, and has ${borrower.shares} shares`,
);
check(`the lender, ${liquidation.contracts.lender}`, lender.dollars >= LENT.day, `lent $${LENT.day}, and has $${lender.dollars}`);
const all = units(got) + units(borrower.shares) + units(vault.shares);
check("no share is missing", all === units(DAY.shares), `${all / UNIT} of ${DAY.shares}`);

console.log("\nThe same crash in Blend alone");
{
  const { pool, feed, borrower, lender } = alone.contracts;
  const [config, positions, dollars] = await Promise.all([
    patiently(() => read(pool, "get_config", [])),
    patiently(() => read(pool, "get_positions", [new Address(borrower).toScVal()])),
    dollarsOf(lender),
  ]);
  check("the pool reads the feed, with nothing in between", config.oracle === feed, feed);
  check("the borrower owes nothing", Object.keys(positions.liabilities).length === 0, borrower);
  check(`the lender, ${lender}`, dollars === alone.lender && dollars >= LENT.day, `lent $${LENT.day}, and has $${dollars}`);
}

console.log("\nA real crash on the day of a dividend");
{
  const { token, oracle, pool, lender, borrower, liquidator } = hit.contracts;
  const [config, positions, dollars, kept, bought] = await Promise.all([
    patiently(() => read(pool, "get_config", [])),
    patiently(() => read(pool, "get_positions", [new Address(borrower).toScVal()])),
    dollarsOf(lender),
    sharesIn(token, borrower),
    sharesIn(token, liquidator),
  ]);
  check("the pool reads SplitProof", config.oracle === oracle, oracle);
  check("there was no price while the dividend was missing, nor right after it", isDeepStrictEqual(hit.waited, ["closing", "value-moved"]));
  check("the borrower owes nothing", Object.keys(positions.liabilities).length === 0, borrower);
  check("the shares are where they ended", kept === hit.ending.borrower && bought === hit.ending.liquidator, `${kept} and ${bought}`);
  check(`the lender, ${lender}`, dollars === hit.ending.lender && dollars >= LENT.day, `lent $${LENT.day}, and has $${dollars}`);
}

console.log("\nThe receipts");
const hashes = new Set(
  [...Object.values(receipts).flatMap((row) => Object.values(row)), ...Object.values(cases ?? {}), liquidation.receipts, alone.receipts, whole.receipts, hit.receipts, solo.receipts]
    .flat()
    .map(({ hash }) => hash),
);
const found = await Promise.all([...hashes].map((hash) => get(`transactions/${hash}`)));
check("every transaction went through", found.every(({ successful }) => successful), `${hashes.size}`);

const compared = built === running.length ? "" : " Run `make build` first to compare the code in this folder too.";
console.log(wrong ? `\n${wrong} things are wrong.` : `\nEverything checked matches.${compared}`);
process.exitCode = wrong ? 1 : 0;

function ADMIN() {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Admin")]).toXDR("base64");
}
