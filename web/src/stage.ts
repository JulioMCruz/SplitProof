// Talks to the demo stage on Stellar testnet. Used by the page and by `npm run demo`.

import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  Operation,
  type Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };

const RPC_URL = "https://soroban-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";
export const EXPLORER = "https://stellar.expert/explorer/testnet";

export const STAGE = deployment.stage;
/** Test stock and test dollar both use 7 decimals. */
export const UNIT = 10_000_000;
/** Shares per token come with 18 decimals. */
export const ONE_SHARE = 10n ** 18n;

/** What a SanDisk share cost before and after its 8-for-1 split of November 20, 2026. */
export const BEFORE = { price: 755.16, shares: 1 };
export const AFTER = { price: 89.91, shares: 8 };
/** What an IBM share cost before, right after and days after its fall of July 14, 2026. No split. */
export const CRASH = { before: 290.23, open: 226.37, low: 205.77 };
/** Tokens in each pool. */
export const TOKENS = 10;

/**
 * A split changes the price of a share and the shares in a token. Which one changes first? Or does
 * the stock really crash, with no split at all? In the same order as the contract.
 */
export const STORIES = ["price-first", "count-first", "crash"] as const;
export type Story = (typeof STORIES)[number];

/** Seconds a transaction stays valid. A person with a wallet needs time to read it. */
const TIME_TO_SIGN = 180;

/** SplitProof's `Status`, in the same order as the contract. */
export const STATUS = [
  "open",
  "closing",
  "waiting",
  "ready",
  "no-mark",
  "value-moved",
  "unannounced",
  "no-price",
  "no-count",
  "stale-count",
  "ambiguous",
  "new-price",
  "old-price",
  "missed-report",
] as const;
export type Status = (typeof STATUS)[number];

export type Loan = {
  /** What the pool thinks one token is worth, in dollars. `null` while it has no price. */
  price: number | null;
  /** Tokens put up as collateral. */
  collateral: number;
  /** Dollars owed. */
  debt: number;
  inLiquidation: boolean;
};

export type Pool = "careful" | "guarded";
export type Scene = Record<"stock" | "usd" | "feed" | "registry" | "oracle" | Pool, string>;

export type View = {
  /** Ledger time, in seconds. */
  now: number;
  scene: Scene;
  sharesPerToken: number;
  sharePrice: number;
  status: Status;
} & Record<Pool, Loan>;

export type Answer =
  | "went-through"
  | "no-price"
  | "healthy-loan"
  | "not-enough-collateral"
  | "in-liquidation"
  | "other";
export type Outcome = Record<Pool, Answer>;
/** Whoever runs the demo: a throwaway account, or the visitor's own wallet. */
export type Visitor = {
  address: string;
  sign: (tx: Transaction) => Transaction | Promise<Transaction>;
};
export type Sent<T> = { hash: string; value: T };

/** A problem already explained in plain words. Anything else is the network. */
export class StageError extends Error {}

/** How long to wait for one answer, in milliseconds. */
const PATIENCE = 20_000;
/**
 * What a step offers to get into a ledger, in stroops: 0.1 test XLM. Stellar charges only what is
 * needed. At the minimum, 2 of 5 transactions never got in on a busy day on testnet.
 */
const BID = "1000000";
/** The most a step may cost, in stroops: 20 test XLM. Opening the pools takes about 10. */
const MAX_FEE = 200_000_000;

export const server = new rpc.Server(RPC_URL, { timeout: PATIENCE });

/** A throwaway testnet account, created in memory and funded by Stellar's faucet. */
export async function newVisitor(): Promise<Visitor> {
  const key = Keypair.random();
  const sign = (tx: Transaction) => {
    tx.sign(key);
    return tx;
  };
  await fund(key.publicKey());
  return { address: key.publicKey(), sign };
}

/** Give a new account its test money. */
async function fund(address: string) {
  const response = await fetch(`${FRIENDBOT_URL}/?addr=${address}`, {
    signal: AbortSignal.timeout(PATIENCE),
  });
  if (!response.ok)
    throw new StageError("Stellar's testnet faucet is busy. Try again in a minute.");
}

/** A wallet's account may not exist on testnet yet. */
export async function ensureFunded({ address }: Visitor) {
  const accountId = Keypair.fromPublicKey(address).xdrPublicKey();
  const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId }));
  const { entries } = await server.getLedgerEntries(key);
  if (entries.length === 0) await fund(address);
}

/** Deploy this visitor's contracts and open the same loan in both pools. */
export const open = (visitor: Visitor, story: Story): Promise<Sent<Scene>> =>
  send(visitor, STAGE, "open", [account(visitor), u32(STORIES.indexOf(story))]);

/** Announce the split and record the price of a share before it. */
export const announce = (visitor: Visitor): Promise<Sent<void>> =>
  send(visitor, STAGE, "announce", [account(visitor)]);

/** One of the two numbers changes. Which one depends on the story. */
export const changeOne = (visitor: Visitor): Promise<Sent<void>> =>
  send(visitor, STAGE, "change_one", [account(visitor)]);

/** And the other one follows. */
export const changeOther = (visitor: Visitor): Promise<Sent<void>> =>
  send(visitor, STAGE, "change_other", [account(visitor)]);

/** Go after both pools in one transaction. */
export const strike = (visitor: Visitor) => both(visitor, "strike", [account(visitor)]);

/** An ordinary request: so many dollars more from each pool, against the same stock. */
export const borrow = (visitor: Visitor, dollars: number) =>
  both(visitor, "borrow", [
    account(visitor),
    nativeToScVal(BigInt(dollars) * BigInt(UNIT), { type: "i128" }),
  ]);

async function both(visitor: Visitor, method: string, args: xdr.ScVal[]): Promise<Sent<Outcome>> {
  const { hash, value } = await send<Record<Pool, number>>(visitor, STAGE, method, args);
  return { hash, value: { careful: answer(value.careful), guarded: answer(value.guarded) } };
}

/** Ask SplitProof to check the numbers and serve prices again. Anyone can, so it needs no permission. */
export async function reopen(visitor: Visitor, scene: Scene): Promise<Sent<unknown>> {
  return send(visitor, scene.oracle, "reopen", [new Address(scene.stock).toScVal()], false);
}

/** Read everything the page shows. Costs nothing and changes nothing. */
export async function look(visitor: Pick<Visitor, "address">): Promise<View> {
  const raw = await read(STAGE, "look", [account(visitor)]);
  return {
    now: Number(raw.now),
    scene: raw.scene,
    sharesPerToken: shares(raw.shares_per_token),
    sharePrice: units(raw.share_price),
    status: STATUS[raw.oracle_status] ?? "no-price",
    careful: loan(raw.careful),
    guarded: loan(raw.guarded),
  };
}

/** Any account can read. This one is all zeros and nobody has its key. */
export const READER = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export async function read(contract: string, method: string, args: xdr.ScVal[]) {
  const tx = assemble(new Account(READER, "0"), invoke(contract, method, args));
  const result = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(result) || !result.result) {
    throw new StageError(`Could not read "${method}" from Stellar testnet.`);
  }
  return scValToNative(result.result.retval);
}

/** The hash of the code that a contract runs, or nothing when it runs none of its own. */
export async function codeOf(contract: string, from: rpc.Server = server): Promise<string | null> {
  const { val } = await patiently(() => from.getContractData(contract, xdr.ScVal.scvLedgerKeyContractInstance()));
  if (val.type !== "contractData" || val.contractData.val.type !== "scvContractInstance") return null;
  const { executable } = val.contractData.val.instance;
  if (executable.type !== "contractExecutableWasm") return null;
  return Array.from(executable.wasmHash.value, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function loan(raw: {
  price: bigint;
  collateral: bigint;
  debt: bigint;
  in_liquidation: boolean;
}): Loan {
  return {
    price: raw.price > 0n ? units(raw.price) : null,
    collateral: units(raw.collateral),
    debt: units(raw.debt),
    inLiquidation: raw.in_liquidation,
  };
}

/** The stage reports 0, 1, 2 or one of Blend's own error codes. */
export function answer(code: number): Answer {
  switch (code) {
    case 0:
      return "went-through";
    case 1:
      return "no-price";
    case 1205:
      return "not-enough-collateral";
    case 1211:
      return "healthy-loan";
    case 1212:
      return "in-liquidation";
    default:
      return "other";
  }
}

const units = (value: bigint) => Number(value) / UNIT;
export const shares = (value: bigint) => Number((value * 1_000_000n) / ONE_SHARE) / 1_000_000;
const u32 = (value: number) => nativeToScVal(value, { type: "u32" });
const account = ({ address }: Pick<Visitor, "address">) => new Address(address).toScVal();

const assemble = (source: Account, operation: xdr.Operation) =>
  new TransactionBuilder(source, { fee: BID, networkPassphrase: Networks.TESTNET })
    .addOperation(operation)
    .setTimeout(TIME_TO_SIGN)
    .build();
const invoke = (contract: string, method: string, args: xdr.ScVal[]) =>
  new Contract(contract).call(method, ...args);

/** Send one call. */
export const send = <T>(
  visitor: Visitor,
  contract: string,
  method: string,
  args: xdr.ScVal[],
  asks = true,
): Promise<Sent<T>> => transact(visitor, method, invoke(contract, method, args), asks);

/** A new contract from code that is on the network already. The answer is its address. */
export const create = (visitor: Visitor, wasm: string, args: xdr.ScVal[], salt: Uint8Array): Promise<Sent<string>> =>
  transact(
    visitor,
    "create",
    Operation.createCustomContract({
      address: new Address(visitor.address),
      wasmHash: bytes(wasm),
      constructorArgs: args,
      salt,
    }),
  );

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16));

/**
 * Send one operation. After a problem, the same one by the same visitor picks up the transaction already
 * signed for as long as it can still land, so trying again never does a step twice.
 */
export async function transact<T>(
  visitor: Visitor,
  method: string,
  operation: xdr.Operation,
  asks = true,
): Promise<Sent<T>> {
  const call = operation.toXDR("base64");
  const before = pending.get(visitor);
  let tx = before?.call === call ? before.tx : null;
  if (tx) {
    const seen = await server.getTransaction(hashOf(tx));
    if (seen.status === rpc.Api.GetTransactionStatus.SUCCESS) return landed(visitor, tx, seen);
    if (seen.status === rpc.Api.GetTransactionStatus.FAILED || expired(tx, seen)) tx = null;
  }
  if (!tx) {
    const draft = assemble(await server.getAccount(visitor.address), operation);
    const prepared = await server.prepareTransaction(draft).catch(() => {
      throw new StageError(`Stellar testnet refused the "${method}" step.`);
    });
    if (!asksOnlyFor(prepared, asks)) {
      throw new StageError("Stellar's server asked for more than this step needs. Nothing was sent.");
    }
    tx = await visitor.sign(prepared);
    pending.set(visitor, { call, tx });
  }

  const { status } = await server.sendTransaction(tx);
  if (status === "ERROR") {
    pending.delete(visitor);
    throw new StageError(`Stellar testnet did not take the "${method}" transaction. Try again.`);
  }
  const hash = hashOf(tx);
  const result = await server.pollTransaction(hash, { attempts: 30 });
  if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) return landed(visitor, tx, result);
  if (result.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
    throw new StageError("Stellar has not confirmed this step yet. Try again to keep waiting.");
  }
  pending.delete(visitor);
  throw new StageError(`The "${method}" transaction did not go through: ${EXPLORER}/tx/${hash}`);
}

/** Blend's own reason to refuse a call, without sending it. `null` when it would go through. */
export async function refusal(
  visitor: Visitor,
  contract: string,
  method: string,
  args: xdr.ScVal[],
): Promise<Answer | null> {
  const draft = assemble(await server.getAccount(visitor.address), invoke(contract, method, args));
  const result = await server.simulateTransaction(draft);
  if (!rpc.Api.isSimulationError(result)) return null;
  return answer(Number(/Error\(Contract, #(\d+)\)/.exec(result.error)?.[1] ?? 2));
}

/**
 * Send a call that the contract refuses, so that the refusal has a receipt too. The answer is its reason.
 *
 * Stellar's server only prepares calls that go through. So it prepares `fine`, the same call for less, and
 * this one goes out with what that one may read and spend. The signature is for `args` and nothing else.
 */
export async function refused(
  visitor: Visitor,
  contract: string,
  method: string,
  args: xdr.ScVal[],
  fine: xdr.ScVal[],
): Promise<Sent<Answer>> {
  const source = await server.getAccount(visitor.address);
  const ready = await server.simulateTransaction(assemble(source, invoke(contract, method, fine)));
  const [operation] = assemble(source, invoke(contract, method, args)).operations;
  const entry = rpc.Api.isSimulationSuccess(ready) && ready.result?.auth[0];
  if (!entry || operation?.type !== "invokeHostFunction" || operation.func.type !== "hostFunctionTypeInvokeContract") {
    throw new StageError(`Stellar testnet refused the "${method}" step.`);
  }
  const { func } = operation;
  const call = xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(func.invokeContract);
  const rootInvocation = new xdr.SorobanAuthorizedInvocation({ function: call, subInvocations: [] });
  const auth = [new xdr.SorobanAuthorizationEntry({ credentials: entry.credentials, rootInvocation })];
  // Building the two above moved the number of the account's next transaction.
  const tx = new TransactionBuilder(await server.getAccount(visitor.address), {
    fee: String(Number(BID) + Number(ready.minResourceFee)),
    networkPassphrase: Networks.TESTNET,
    sorobanData: ready.transactionData.build(),
  })
    .addOperation(Operation.invokeHostFunction({ func, auth }))
    .setTimeout(TIME_TO_SIGN)
    .build();
  if (!asksOnlyFor(tx, true)) throw new StageError("This step asks for more than it needs. Nothing was sent.");
  const { hash } = await server.sendTransaction(await visitor.sign(tx));
  const result = await server.pollTransaction(hash, { attempts: 30 });
  if (result.status !== rpc.Api.GetTransactionStatus.FAILED) {
    throw new StageError(`The "${method}" transaction was not refused: ${EXPLORER}/tx/${hash}`);
  }
  return { hash, value: answer(reason(result.diagnosticEventsXdr ?? [])) };
}

/** The number of the error in what a contract left behind. */
function reason(events: readonly xdr.DiagnosticEvent[]): number {
  return Number(/"contract":(\d+)/.exec(JSON.stringify(events))?.[1] ?? 2);
}

/** A server of testnet can be some seconds behind. Read again until the answer is between these two. */
export async function caughtUp(read: () => Promise<number>, least: number, most = Infinity): Promise<number> {
  for (let tries = 0; tries < 30; tries++) {
    const found = await read();
    if (found >= least && found <= most) return found;
    await new Promise((done) => setTimeout(done, 1_000));
  }
  throw new StageError("Stellar testnet did not catch up.");
}

/** Testnet turns some calls away. A step that is sent again never happens twice. */
export async function patiently<T>(call: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (error) {
      if (attempt === 5) throw error;
      await new Promise((done) => setTimeout(done, 1_500));
    }
  }
}

/** The last transaction each visitor signed, until Stellar confirms it. */
const pending = new WeakMap<Visitor, { call: string; tx: Transaction }>();

function landed<T>(
  visitor: Visitor,
  tx: Transaction,
  { returnValue }: rpc.Api.GetSuccessfulTransactionResponse,
): Sent<T> {
  pending.delete(visitor);
  return { hash: hashOf(tx), value: (returnValue && scValToNative(returnValue)) as T };
}

const hashOf = (tx: Transaction) =>
  Array.from(tx.hash(), (byte) => byte.toString(16).padStart(2, "0")).join("");

const expired = (tx: Transaction, { latestLedgerCloseTime }: { latestLedgerCloseTime: number }) =>
  latestLedgerCloseTime > Number(tx.timeBounds?.maxTime ?? 0);

/**
 * Stellar's server fills in the fee and what the signature allows. Check both before anyone signs:
 * the signature may allow this very call and nothing else, or nothing at all when `asks` is false.
 */
function asksOnlyFor(tx: Transaction, asks: boolean): boolean {
  const [operation] = tx.operations;
  if (Number(tx.fee) > MAX_FEE || tx.operations.length !== 1) return false;
  if (operation?.type !== "invokeHostFunction") return false;
  const { func, auth = [] } = operation;
  if (!asks) return auth.length === 0;
  const [entry] = auth;
  const root = entry?.rootInvocation.function;
  if (auth.length !== 1 || entry?.credentials.type !== "sorobanCredentialsSourceAccount") return false;
  if (func.type === "hostFunctionTypeCreateContractV2") {
    return (
      root?.type === "sorobanAuthorizedFunctionTypeCreateContractV2HostFn" &&
      root.createContractV2HostFn.toXDR("base64") === func.createContractV2.toXDR("base64")
    );
  }
  return (
    root?.type === "sorobanAuthorizedFunctionTypeContractFn" &&
    func.type === "hostFunctionTypeInvokeContract" &&
    root.contractFn.toXDR("base64") === func.invokeContract.toXDR("base64")
  );
}
