// The issuer stays in control, on Stellar testnet: `npm run issuer-day`. A fund's issuer approves every
// holder, can take shares back and can freeze an account. All of that still works on shares that are in
// a vault and stand behind a loan. `--save` writes the run down, and `--check` compares it with testnet.
//
// The issuer of tFUND is a contract with no function for this. So this run makes another token, dayFUND,
// with the same switches as BENJI. The vault, SplitProof and the pool run the code of the other runs.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Asset, Contract, Networks, StrKey, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { USDC, buyOnStellar } from "./exchange.ts";
import { DAY, FUND, type Receipt } from "./fund.ts";
import { account, call, draft, list, look, openFund, people, request, setSwitches, submit, units } from "./own-fund.ts";
import { EXPLORER, ONE_SHARE, UNIT, patiently, read, server, type Visitor } from "./stage.ts";

/** Shares in the vault, how many of its tokens a stranger gets, and how many shares the issuer takes back. */
const ISSUED = { shares: 510, given: 10, taken: 102 };
/** What the lender puts in the pool, what the borrower owes, and what it pays while the vault is frozen. */
const DOLLARS = { lent: 6_000, loan: 5_000, paid: 1_000 };
/** What a Stellar asset answers about an account that its issuer did not approve. */
const NOT_APPROVED = "balance is deauthorized";
/** Blend's names for what a request asks. */
const [SUPPLY, SUPPLY_COLLATERAL, BORROW, REPAY] = [0, 2, 4, 5];

type People = Record<"issuer" | "borrower" | "stranger", string>;
type Place = Record<"token" | "vault" | "oracle" | "pool", string>;
type Recorded = {
  date: string;
  contracts: People & Place;
  /** What a token of the vault was worth: before, with fewer shares, frozen, and after. */
  prices: (number | null)[];
  receipts: Receipt[];
};
const FILE = new URL("./issuer-recorded.json", import.meta.url);

/**
 * The stranger tries to take shares out. It is a simulation, and nothing is sent. The answer is what the
 * fund's token says, or `null` when it does not refuse. The first contract that fails is the one that
 * refuses, and the vault above it only passes the error on.
 */
async function takeOut({ stranger, vault, token }: People & Place): Promise<string | null> {
  const withdraw = new Contract(vault).call("withdraw", account(stranger), units(ISSUED.given));
  const tx = await patiently(() => draft({ address: stranger }, withdraw));
  const result = await patiently(() => server.simulateTransaction(tx));
  if (!rpc.Api.isSimulationError(result)) return null;
  for (const { event } of result.events) {
    const { topics, data } = event.body.v0;
    if (topics[0]?.type !== "scvSymbol" || scValToNative(topics[0]) !== "error") continue;
    const from = event.contractId && StrKey.encodeContract(event.contractId.value);
    return from === token ? String(scValToNative(data)) : null;
  }
  return null;
}

async function run(): Promise<Recorded> {
  const [issuer, keeper, lender, ana, stranger] = await people(5);
  const asset = new Asset("dayFUND", issuer.address);
  await setSwitches(issuer);
  const holds = (who: Visitor) => buyOnStellar(who, [{ asset }]);
  const [place] = await Promise.all([
    openFund({ issuer, keeper, owner: lender }, asset, DAY.before),
    holds(ana),
    holds(stranger),
  ]);
  const { token, vault, oracle, pool } = place;
  const contracts = { token, vault, oracle, pool, issuer: issuer.address, borrower: ana.address, stranger: stranger.address };
  console.log(`dayFUND, issued by ${issuer.address}\n`);

  const receipts: Receipt[] = [];
  const prices: Recorded["prices"] = [];
  const tell = (name: string, say: string, { hash }: { hash: string }) => {
    receipts.push({ hash, name });
    console.log(`${say}\n    ${EXPLORER}/tx/${hash}`);
  };
  const see = async () => {
    const { price, status } = await look(place);
    prices.push(price);
    console.log(`    One token of the vault: ${price === null ? `no price (${status})` : `$${price.toFixed(2)}`}`);
  };
  const approve = (who: string, value: boolean) =>
    call(issuer, token, "set_authorized", account(who), nativeToScVal(value));

  tell("Vault approved", "The issuer approves the vault, like any other holder", await approve(vault, true));
  await list(keeper, place, asset, ONE_SHARE, DAY.before);
  tell("Borrower approved", "And the borrower", await approve(ana.address, true));
  await Promise.all([
    call(issuer, token, "mint", account(ana.address), units(ISSUED.shares)),
    buyOnStellar(lender, [{ asset: USDC, amount: `${DOLLARS.lent}`, most: "9500" }]),
    buyOnStellar(ana, [{ asset: USDC }]),
  ]);
  await submit(lender, pool, request(SUPPLY, FUND.usdc, DOLLARS.lent));
  const inside = await call<bigint>(ana, vault, "deposit", account(ana.address), units(ISSUED.shares));
  tell("Deposit", `${ISSUED.shares} shares go into the vault`, inside);
  const collateral = Number(inside.value) / UNIT - ISSUED.given;
  const loan = await submit(ana, pool, request(SUPPLY_COLLATERAL, vault, collateral), request(BORROW, FUND.usdc, DOLLARS.loan));
  tell("Loan", `$${DOLLARS.loan.toLocaleString("en-US")} on ${collateral} tokens of the vault`, loan);
  await see();

  console.log("\nAn account that is not approved");
  const gift = await call(ana, vault, "transfer", account(ana.address), account(stranger.address), units(ISSUED.given));
  tell("Tokens to a stranger", `It gets ${ISSUED.given} tokens of the vault`, gift);
  const refused = await takeOut(contracts);
  if (refused !== NOT_APPROVED) throw new Error("The fund did not refuse to give the shares out.");
  console.log(`It cannot take the shares out: the fund's token refuses, "${refused}"`);
  console.log("    No receipt: this is a simulation, and Stellar refuses it before anybody signs");

  console.log("\nThe issuer takes shares back");
  const taken = await call(issuer, token, "clawback", account(vault), units(ISSUED.taken));
  tell("Shares taken back", `${ISSUED.taken} of the ${ISSUED.shares} shares in the vault`, taken);
  await see();

  console.log("\nThe issuer freezes the vault");
  tell("Frozen", "Its shares cannot move", await approve(vault, false));
  await see();
  const paid = await submit(ana, pool, request(REPAY, FUND.usdc, DOLLARS.paid));
  tell("Pay back", `Paying back still works: $${DOLLARS.paid.toLocaleString("en-US")} of the loan`, paid);

  console.log("\nThe issuer lets it go again");
  tell("Unfrozen", "The vault is approved again", await approve(vault, true));
  await see();

  const left = (DAY.before * (ISSUED.shares - ISSUED.taken)) / ISSUED.shares;
  const wanted = [DAY.before, left, null, left];
  const right = prices.every((price, index) =>
    price === null || wanted[index] === null ? price === wanted[index] : Math.abs(price - wanted[index]!) < 0.0001,
  );
  if (!right) throw new Error(`The prices were ${prices.join(", ")}.`);
  return { date: new Date().toISOString().slice(0, 10), contracts, prices, receipts };
}

/** The hash of the code a contract runs. */
async function code(contract: string) {
  const key = xdr.ScVal.scvLedgerKeyContractInstance();
  const { val } = await patiently(() => server.getContractData(contract, key));
  if (val.type !== "contractData" || val.contractData.val.type !== "scvContractInstance") return "none";
  const { executable } = val.contractData.val.instance;
  return executable.type === "contractExecutableWasm" ? Buffer.from(executable.wasmHash.value).toString("hex") : "none";
}

/** Look at the recorded run again. Prices are left out: SplitProof stops giving one a day later. */
async function check({ contracts, receipts }: Recorded) {
  const { issuer, borrower, stranger, token, vault, oracle, pool } = contracts;
  const horizon = (path: string) =>
    patiently(async () => {
      const response = await fetch(`https://horizon-testnet.stellar.org/${path}`, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`Stellar answered ${response.status} for ${path}.`);
      return response.json();
    });
  const approved = (who: string) => patiently(() => read(token, "authorized", [account(who)]));
  const [codes, { flags }, held, vaultIn, borrowerIn, strangerIn, refused, landed] = await Promise.all([
    Promise.all([vault, oracle, pool].map(code)),
    horizon(`accounts/${issuer}`),
    patiently(() => read(vault, "total_shares", [])),
    approved(vault),
    approved(borrower),
    approved(stranger),
    takeOut(contracts),
    Promise.all(receipts.map(({ hash }) => horizon(`transactions/${hash}`))),
  ]);
  const { vault: vaultCode, splitproof_oracle } = FUND.wasm;
  const lines: [what: string, right: boolean][] = [
    ["the vault, SplitProof and the pool run the code of the other runs", codes.join() === [vaultCode, splitproof_oracle, deployment.wasm.blend_pool_v2].join()],
    ["dayFUND has the switches of BENJI", flags.auth_required && flags.auth_revocable && flags.auth_clawback_enabled],
    ["the token is the one of that issuer", new Asset("dayFUND", issuer).contractId(Networks.TESTNET) === token],
    [`the vault has ${ISSUED.shares - ISSUED.taken} shares, without the ${ISSUED.taken} taken back`, Number(held) / UNIT === ISSUED.shares - ISSUED.taken],
    ["the vault and the borrower are approved, and the stranger is not", vaultIn && borrowerIn && !strangerIn],
    ["the fund's token still refuses to give the stranger its shares", refused === NOT_APPROVED],
    [`every transaction went through (${receipts.length})`, landed.every(({ successful }) => successful)],
  ];
  for (const [what, right] of lines) console.log(`  ${right ? "ok   " : "WRONG"} ${what}`);
  if (!lines.every(([, right]) => right)) process.exitCode = 1;
}

if (process.argv.includes("--check")) {
  if (!existsSync(FILE)) throw new Error("No run is recorded. Use --save first.");
  console.log("The recorded day of the issuer, on Stellar testnet");
  await check(JSON.parse(readFileSync(FILE, "utf8")));
} else {
  console.log("The issuer of a fund stays in control, on Stellar testnet. This takes about two minutes.");
  console.log("This is not the tFUND of the other runs: it is another token, made for this run.\n");
  const recorded = await run();
  if (process.argv.includes("--save")) writeFileSync(FILE, `${JSON.stringify(recorded, null, 2)}\n`);
}
