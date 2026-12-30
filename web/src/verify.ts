// Checks the fund's demo from the outside: `npm run verify`. It reads the code, the balances and the
// receipts from Stellar testnet, and compares them with what this repository says about them.
//
// `make verify` also builds every contract of this repository, and compares the code on the network with it.
// There a build that is missing counts as wrong. The stocks run SplitProof from before it learned about
// dividends, so it builds that one too.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { asked, decided } from "./answers.ts";
import answers from "./answers.json" with { type: "json" };
import { crashDay, sharesIn } from "./crash-day.ts";
import { DAY, FUND, LENT, SHARES, WAYS, dollarsOf, sharesOf, type Way } from "./fund.ts";
import { recorded } from "./fund-record.ts";
import splits from "./recorded.json" with { type: "json" };
import { RESULTS, type Result } from "./home-words.ts";
import { finalBalances, poolsNow, results } from "./results.ts";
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

const { contracts, receipts, cases, returned, days, whole } = recorded();
if (!contracts || !receipts || !returned || !days || !whole?.dividend || !whole.crash) throw new Error("No run is recorded. See fund-record.ts.");

const hit = crashDay();
const NAME: Record<Way, string> = { plain: "Blend alone", solo: "the vault alone", vault: "with SplitProof" };
/** The two days that go on until everybody is home. */
const LONG = [["the dividend", whole.dividend], ["the crash", whole.crash]] as const;

console.log("The code on testnet");
const EARLIER = "earlier/target/";
/** Whether the code of every contract has to be in this folder. */
const ALL = process.argv.includes("--all");
const [split, early, pause] = await Promise.all([poolsNow("split"), poolsNow("early"), poolsNow("pause")]);
const multiplies = (await patiently(() => read(split.scene.careful, "get_config", []))).oracle as string;
const running: [what: string, contract: string, name: string, hash: string][] = [
  ["the stage of the stocks", deployment.stage, "demo_stage", deployment.wasm.demo_stage],
  ["its insurance fund for the pools", deployment.backstop, "demo_backstop", deployment.wasm.demo_backstop],
  ["the split, its price feed", split.scene.feed, "demo_feed", deployment.wasm.demo_feed],
  ["the split, its share counts", split.scene.registry, "share_registry", deployment.wasm.share_registry],
  ["the split, its test dollar", split.scene.usd, "share_token", deployment.wasm.share_token],
  ["the split, the price that multiplies", multiplies, "demo_multiply", deployment.wasm.demo_multiply],
  ["the split, SplitProof", split.scene.oracle, `${EARLIER}splitproof_oracle`, deployment.wasm.splitproof_oracle],
  ["the split, its pool", split.scene.guarded, "", deployment.wasm.blend_pool_v2],
  ["the split, the pool that multiplies", split.scene.careful, "", deployment.wasm.blend_pool_v2],
  ["the split with the price first, SplitProof", early.scene.oracle, `${EARLIER}splitproof_oracle`, deployment.wasm.splitproof_oracle],
  ["the split with the price first, its pool", early.scene.guarded, "", deployment.wasm.blend_pool_v2],
  ["the split with the price first, the pool that multiplies", early.scene.careful, "", deployment.wasm.blend_pool_v2],
  ["the crash of IBM, SplitProof", pause.scene.oracle, `${EARLIER}splitproof_oracle`, deployment.wasm.splitproof_oracle],
  ["the crash of IBM, its pool", pause.scene.guarded, "", deployment.wasm.blend_pool_v2],
  ["the crash of IBM, the pool with the pause", pause.scene.careful, "", deployment.wasm.blend_pool_v2],
  ["today's share counts", deployment.registry, "share_registry", deployment.wasm.share_registry],
  ["today's prices, the feed that checks who signed", deployment.live.feed, "signed_feed", deployment.wasm.signed_feed],
  ["today's prices, the router", deployment.live.router, "feed_router", deployment.wasm.feed_router],
  ["today's prices, SplitProof", deployment.live.oracle, `${EARLIER}splitproof_oracle`, deployment.wasm.splitproof_oracle],
  ["today's prices, the open pool", deployment.live.pool, "", deployment.wasm.blend_pool_v2],
  ["the stage", FUND.stage, "fund_stage", FUND.wasm.fund_stage],
  ["the vault", contracts.vault, "vault", FUND.wasm.vault],
  ["SplitProof", contracts.oracle, "splitproof_oracle", FUND.wasm.splitproof_oracle],
  ["the pool with the vault", contracts.guarded, "", deployment.wasm.blend_pool_v2],
  ["the pool without it", contracts.plain!, "", deployment.wasm.blend_pool_v2],
  ["the pool without it on the day of the dividend", days.dividend!.plain!, "", deployment.wasm.blend_pool_v2],
  ...LONG.flatMap(([what, { contracts: where }]): [string, string, string, string][] => [
    [`${what} in Blend alone, the pool`, where.plain!, "", deployment.wasm.blend_pool_v2],
    [`${what} with the vault alone, the pool`, where.solo!, "", deployment.wasm.blend_pool_v2],
    ["its price that does not wait", where.usual!, "demo_vault_price", FUND.wasm.demo_vault_price],
    [`${what} with SplitProof, the pool`, where.guarded, "", deployment.wasm.blend_pool_v2],
    ["its SplitProof", where.oracle, "splitproof_oracle", FUND.wasm.splitproof_oracle],
  ]),
  ["the pool of the crash on the day of a dividend", hit.contracts.pool, "", deployment.wasm.blend_pool_v2],
  ["its vault", hit.contracts.vault, "vault", FUND.wasm.vault],
  ["its SplitProof", hit.contracts.oracle, "splitproof_oracle", FUND.wasm.splitproof_oracle],
];
let built = 0;
await Promise.all(running.map(([, contract]) => code(contract))).then((hashes) => {
  for (const [index, [what, contract, name, hash]] of running.entries()) {
    check(`${what}, ${contract}`, hashes[index] === hash, hash.slice(0, 8));
    const release = name.startsWith(EARLIER) ? `target/${EARLIER}` : "target/";
    const file = name ? `${release}wasm32v1-none/release/${name.replace(EARLIER, "")}.wasm` : "vendor/blend_pool_v2.wasm";
    const local = new URL(file, ROOT);
    if (!existsSync(local)) {
      if (ALL) check(`${file} is in this folder`, false, "not built");
      continue;
    }
    built++;
    if (sha256(local) !== hash) check(`${file} is the same code`, false, sha256(local).slice(0, 8));
  }
});
console.log(`        ${built} of ${running.length} compared with the files in this folder`);

console.log("\nWhat both pools answered to the same request");
const ASKED = {
  "count-first": { struck: "$20,000 more, on 80 shares at the old price", retried: "the same again, at the right price", lent: "$500 more" },
  "price-first": { struck: "sell the loan, on 10 shares at the new price", retried: "sell it again, at the right price", lent: "$500 more" },
  crash: { struck: "sell the loan, with IBM 22% lower", retried: "sell it again, days later" },
} as Record<string, Record<string, string>>;
for (const { story, step, hash, outcome } of asked) {
  const { result_xdr } = await get(`transactions/${hash}`);
  const { kept, outcome: said } = decided((answers as Record<string, string>)[hash]!, result_xdr);
  const other = story === "crash" ? "with a 20% pause" : "price × shares";
  check(`${ASKED[story]![step]}`, kept && isDeepStrictEqual(said, outcome), `${other}: ${said.careful}, with SplitProof: ${said.guarded}`);
}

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
const vaults = { "the quiet night": contracts, ...days, ...Object.fromEntries(LONG.map(([what, day]) => [`${what}, to the end`, day.contracts])) };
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

console.log("\nWhere each pool gets its price on the days with a fall");
for (const { plain, solo, usual, oracle, guarded } of [days.dividend!, whole.dividend.contracts, whole.crash.contracts]) {
  const config = (pool: string) => patiently(() => read(pool, "get_config", []));
  const [alone, withIt, vaultOnly, feed] = await Promise.all([
    config(plain!),
    config(guarded),
    solo && config(solo),
    patiently(() => read(oracle, "feed", [])),
  ]);
  check("Blend alone reads the feed that SplitProof reads", alone.oracle === feed, feed);
  if (solo) check("the vault alone reads the price that does not wait", vaultOnly.oracle === usual, usual);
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
const numbers = results({ contracts, returned, days, whole });
for (const one of Object.keys(RESULTS) as Result[]) {
  const { right, found } = await numbers[one];
  check(`${one}, ${RESULTS[one]}`, right, found);
}

console.log("\nThe day of the dividend and the real crash, once everybody is home");
for (const [story, { ways, contracts: where }] of [["dividend", whole.dividend], ["crash", whole.crash]] as const) {
  const balances = finalBalances(story, { contracts, returned, days, whole });
  for (const way of WAYS) {
    const pool = { plain: where.plain!, solo: where.solo!, vault: where.guarded }[way];
    const { right, found } = await balances[way]!;
    const who = story === "crash" ? `the lender put in $${LENT.day}, and has` : "the borrower has";
    check(`${story}, ${NAME[way]}: ${who} ${found}`, right && (story === "dividend" || ways[way].back! >= LENT.day));
    const holder = new Address(where.borrowers[way]!).toScVal();
    const { liabilities, collateral } = await patiently(() => read(pool, "get_positions", [holder]));
    check(`${story}, ${NAME[way]}: the borrower left nothing in the pool`, Object.keys(liabilities).length + Object.keys(collateral).length === 0);
  }
}
{
  const { plain, solo, vault } = whole.dividend.ways;
  const all = (DAY.shares + vault.paid!) * DAY.after;
  check("with SplitProof, every share and the dividend, but for the interest and a night of the others", Math.abs(vault.ends! - all) < 3, `$${vault.ends!.toFixed(2)} of $${all.toFixed(2)}`);
  check("the vault alone ends between the other two", plain.ends! < solo.ends! && solo.ends! < vault.ends!);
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
  [...Object.values(receipts).flatMap((row) => Object.values(row)), ...Object.values(cases ?? {}), whole.dividend.receipts, whole.crash.receipts, hit.receipts, ...Object.values(splits.runs).map(({ frames }) => frames)]
    .flat()
    .map(({ hash }) => hash),
);
const found = await Promise.all([...hashes].map((hash) => get(`transactions/${hash}`)));
check("every transaction went through", found.every(({ successful }) => successful), `${hashes.size}`);

const compared = built === running.length ? "" : " Run `make verify` to build the code of this folder and compare it too.";
console.log(wrong ? `\n${wrong} things are wrong.` : `\nEverything checked matches.${compared}`);
process.exitCode = wrong ? 1 : 0;

function ADMIN() {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Admin")]).toXDR("base64");
}
