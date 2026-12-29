// The issuer stays in control, on Stellar testnet: `npm run issuer-day`. A fund's issuer approves every
// holder, can take shares back and can freeze an account. All of that still works on shares that are in
// a vault and stand behind a loan. `--save` writes the run down, and `--check` compares it with testnet.
//
// The issuer of tFUND is a contract with no function for this. So this run makes another token, dayFUND,
// with the same switches as BENJI. The vault, SplitProof and the pool run the code of the other runs.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Address, Asset, type AuthFlag, Contract, Networks, Operation, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { USDC, buyOnStellar } from "./exchange.ts";
import { DAY, FUND, type Receipt } from "./fund.ts";
import { createPool, openPool } from "./pool-alone.ts";
import { EXPLORER, ONE_SHARE, STATUS, UNIT, create, newVisitor, patiently, read, send, server, type Visitor } from "./stage.ts";

/** Shares in the vault, how many of its tokens a stranger gets, and how many shares the issuer takes back. */
const ISSUED = { shares: 510, given: 10, taken: 102 };
/** What the lender puts in the pool, what the borrower owes, and what it pays while the vault is frozen. */
const DOLLARS = { lent: 6_000, loan: 5_000, paid: 1_000 };
/** The switches: approve every holder, freeze an account, take shares back. */
const SWITCHES = (1 | 2 | 8) as AuthFlag;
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

const account = (address: string) => new Address(address).toScVal();
const units = (amount: number) => nativeToScVal(BigInt(Math.round(amount * UNIT)), { type: "i128" });
const text = (value: string) => nativeToScVal(value, { type: "string" });
const choice = (name: string, ...rest: xdr.ScVal[]) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...rest]);
const SHARE = choice("Other", xdr.ScVal.scvSymbol("dayFUND"));

/** A record for a contract, with the type of each field. */
function record(fields: Record<string, [value: bigint | number | string, type: string | null]>) {
  const entries = Object.entries(fields);
  const values = entries.map(([key, [value, type]]) => [key, type ? value : new Address(String(value))]);
  const types = entries.map(([key, [, type]]) => [key, ["symbol", type]]);
  return nativeToScVal(Object.fromEntries(values), { type: Object.fromEntries(types) });
}

/** The same rules as in contracts/fund-stage/src/lib.rs. */
const RULES = record({
  close_before: [0n, "u64"],
  max_count_age: [86_400n, "u64"],
  max_mark_age: [86_400n, "u64"],
  max_move_bps: [200, "u32"],
  max_price_age: [86_400n, "u64"],
  watch_for: [86_400n, "u64"],
});
const EXPECTED = record({
  multiplier: [ONE_SHARE, "i128"],
  price: [BigInt(Math.round(DAY.before * UNIT)), "i128"],
});

const draft = async ({ address }: Pick<Visitor, "address">, operation: xdr.Operation) =>
  new TransactionBuilder(await server.getAccount(address), { fee: "1000000", networkPassphrase: Networks.TESTNET })
    .addOperation(operation)
    .setTimeout(60)
    .build();

/** One operation that is not a call to a contract. */
async function transact(who: Visitor, operation: xdr.Operation, prepare = false) {
  const tx = await draft(who, operation);
  const signed = await who.sign(prepare ? await server.prepareTransaction(tx) : tx);
  const { hash } = await patiently(() => server.sendTransaction(signed));
  const { status } = await server.pollTransaction(hash, { attempts: 30 });
  if (status !== "SUCCESS") throw new Error(`This transaction did not go through: ${EXPLORER}/tx/${hash}`);
}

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

const call = <T = void>(who: Visitor, contract: string, method: string, ...args: xdr.ScVal[]) =>
  patiently(() => send<T>(who, contract, method, args));
const request = (type: number, address: string, amount: number) =>
  record({ address: [address, null], amount: [BigInt(Math.round(amount * UNIT)), "i128"], request_type: [type, "u32"] });
function submit(who: Visitor, pool: string, ...requests: xdr.ScVal[]) {
  const me = account(who.address);
  return call(who, pool, "submit", me, me, me, xdr.ScVal.scvVec(requests));
}

/** A fund, its vault, a SplitProof that prices it, and a Blend pool that lends dollars against it. */
async function setUp(issuer: Visitor, keeper: Visitor, owner: Visitor, asset: Asset): Promise<Place> {
  const make = async (who: Visitor, wasm: string, ...args: xdr.ScVal[]) => {
    const salt = crypto.getRandomValues(new Uint8Array(32));
    return (await patiently(() => create(who, wasm, args, salt))).value;
  };
  const token = asset.contractId(Networks.TESTNET);
  const [vault, [feed, oracle]] = await Promise.all([
    transact(issuer, Operation.createStellarAssetContract({ asset }), true).then(() =>
      make(issuer, FUND.wasm.vault, account(token), account(issuer.address), units(0), text("Vault dayFUND"), text("vdayFUND")),
    ),
    make(keeper, deployment.wasm.demo_feed, account(keeper.address)).then(async (feed) => {
      const oracle = await make(keeper, FUND.wasm.splitproof_oracle, account(keeper.address), account(feed));
      await call(keeper, feed, "set_price", choice("Stellar", account(FUND.usdc)), units(1));
      return [feed, oracle] as const;
    }),
  ]);
  await call(keeper, feed, "set_price", SHARE, units(DAY.before));
  const pool = await createPool(owner, "Day of the issuer", oracle);
  await openPool(owner, keeper, pool, vault, FUND.usdc);
  return { token, vault, oracle, pool };
}

async function run(): Promise<Recorded> {
  const [issuer, keeper, lender, ana, stranger] = (await Promise.all(
    Array.from({ length: 5 }, () => patiently(newVisitor)),
  )) as [Visitor, Visitor, Visitor, Visitor, Visitor];
  const asset = new Asset("dayFUND", issuer.address);
  // The switches come first: they only count for accounts that start to hold the shares after that.
  await transact(issuer, Operation.setOptions({ setFlags: SWITCHES }));
  const holds = (who: Visitor) => buyOnStellar(who, [{ asset }]);
  const [place] = await Promise.all([
    setUp(issuer, keeper, lender, asset),
    holds(ana),
    holds(stranger),
  ]);
  const { token, vault, oracle, pool } = place;
  const contracts = { ...place, issuer: issuer.address, borrower: ana.address, stranger: stranger.address };
  console.log(`dayFUND, issued by ${issuer.address}\n`);

  const receipts: Receipt[] = [];
  const prices: Recorded["prices"] = [];
  const tell = (name: string, say: string, { hash }: { hash: string }) => {
    receipts.push({ hash, name });
    console.log(`${say}\n    ${EXPLORER}/tx/${hash}`);
  };
  const look = async () => {
    const [found, status] = await Promise.all([
      patiently(() => read(oracle, "lastprice", [choice("Stellar", account(vault))])),
      patiently(() => read(oracle, "status", [account(vault)])),
    ]);
    const price = found ? Number(found.price) / UNIT : null;
    prices.push(price);
    console.log(`    One token of the vault: ${price === null ? `no price (${STATUS[status]})` : `$${price.toFixed(2)}`}`);
  };
  const approve = (who: string, value: boolean) =>
    call(issuer, token, "set_authorized", account(who), nativeToScVal(value));

  tell("Vault approved", "The issuer approves the vault, like any other holder", await approve(vault, true));
  await call(keeper, oracle, "list", account(vault), SHARE, choice("Vault"), RULES, EXPECTED);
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
  await look();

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
  await look();

  console.log("\nThe issuer freezes the vault");
  tell("Frozen", "Its shares cannot move", await approve(vault, false));
  await look();
  const paid = await submit(ana, pool, request(REPAY, FUND.usdc, DOLLARS.paid));
  tell("Pay back", `Paying back still works: $${DOLLARS.paid.toLocaleString("en-US")} of the loan`, paid);

  console.log("\nThe issuer lets it go again");
  tell("Unfrozen", "The vault is approved again", await approve(vault, true));
  await look();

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
