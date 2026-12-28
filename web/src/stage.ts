// Talks to the demo stage on Stellar testnet. Used by the page and by `npm run demo`.

import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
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
const ONE_SHARE = 10n ** 18n;
/** Seconds a transaction stays valid. A person with a wallet needs time to read it. */
const TIME_TO_SIGN = 180;

export type SplitKind = "split" | "reverse";
/** Shares after the split for every `den` shares before it. */
export const RATIO: Record<SplitKind, { num: number; den: number }> = {
  split: { num: 4, den: 1 },
  reverse: { num: 1, den: 10 },
};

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
  "no-token",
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

export type Scene = Record<"stock" | "usd" | "feed" | "oracle" | "plain" | "guarded", string>;

export type View = {
  /** Ledger time, in seconds. */
  now: number;
  scene: Scene;
  sharesPerToken: number;
  sharePrice: number;
  /** When the announced split takes effect, in seconds. `null` before the announcement. */
  effectiveAt: number | null;
  status: Status;
  plain: Loan;
  guarded: Loan;
  cash: number;
};

export type Answer =
  | "went-through"
  | "no-price"
  | "healthy-loan"
  | "not-enough-collateral"
  | "in-liquidation"
  | "other";
export type Outcome = { plain: Answer; guarded: Answer };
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
/** The most a step may cost, in stroops: 20 test XLM. Opening the pools takes about 7. */
const MAX_FEE = 200_000_000;

const server = new rpc.Server(RPC_URL, { timeout: PATIENCE });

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
export async function open(visitor: Visitor): Promise<Sent<Scene>> {
  return send(visitor, STAGE, "open", [account(visitor)]);
}

/** Announce the split and record the price of a share before it. */
export async function announce(
  visitor: Visitor,
  kind: SplitKind,
  seconds: number,
): Promise<Sent<number>> {
  const { num, den } = RATIO[kind];
  const args = [account(visitor), u32(num), u32(den), nativeToScVal(seconds, { type: "u64" })];
  const sent = await send<{ effective_at: bigint }>(visitor, STAGE, "announce", args);
  return { hash: sent.hash, value: Number(sent.value.effective_at) };
}

/** The feed publishes the price of one share after the split. */
export async function publish(visitor: Visitor): Promise<Sent<bigint>> {
  return send(visitor, STAGE, "publish", [account(visitor)]);
}

/** Go after both pools in one transaction. */
export const strike = (visitor: Visitor) => both(visitor, "strike", [account(visitor)]);

/** An ordinary request: so many dollars more from each pool, against the same stock. */
export const borrow = (visitor: Visitor, dollars: number) =>
  both(visitor, "borrow", [
    account(visitor),
    nativeToScVal(BigInt(dollars) * BigInt(UNIT), { type: "i128" }),
  ]);

async function both(visitor: Visitor, method: string, args: xdr.ScVal[]): Promise<Sent<Outcome>> {
  const sent = await send<{ plain: number; guarded: number }>(visitor, STAGE, method, args);
  const { plain, guarded } = sent.value;
  return { hash: sent.hash, value: { plain: answer(plain), guarded: answer(guarded) } };
}

/** Ask SplitProof to check the numbers and serve prices again. Anyone can, so it needs no permission. */
export async function reopen(visitor: Visitor, scene: Scene): Promise<Sent<unknown>> {
  return send(visitor, scene.oracle, "reopen", [new Address(scene.stock).toScVal()], false);
}

/** Read everything the page shows. Costs nothing and changes nothing. */
export async function look(visitor: Visitor): Promise<View> {
  const tx = await build(visitor, STAGE, "look", [account(visitor)]);
  const result = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(result) || !result.result) {
    throw new StageError("Could not read the pools from Stellar testnet.");
  }
  const raw = scValToNative(result.result.retval);
  return {
    now: Number(raw.now),
    scene: raw.scene,
    sharesPerToken: Number((raw.shares_per_token * 1_000_000n) / ONE_SHARE) / 1_000_000,
    sharePrice: units(raw.share_price),
    effectiveAt: raw.effective_at > 0n ? Number(raw.effective_at) : null,
    status: STATUS[raw.oracle_status] ?? "no-token",
    plain: loan(raw.plain),
    guarded: loan(raw.guarded),
    cash: units(raw.cash),
  };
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
function answer(code: number): Answer {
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
const u32 = (value: number) => nativeToScVal(value, { type: "u32" });
const account = (visitor: Visitor) => new Address(visitor.address).toScVal();

async function build(visitor: Visitor, contract: string, method: string, args: xdr.ScVal[]) {
  const source = await server.getAccount(visitor.address);
  return new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(contract).call(method, ...args))
    .setTimeout(TIME_TO_SIGN)
    .build();
}

/**
 * Send one call. After a problem, the same call by the same visitor picks up the transaction already
 * signed for as long as it can still land, so trying again never does a step twice.
 */
export async function send<T>(
  visitor: Visitor,
  contract: string,
  method: string,
  args: xdr.ScVal[],
  asks = true,
): Promise<Sent<T>> {
  const call = [contract, method, ...args.map((arg) => arg.toXDR("base64"))].join();
  const before = pending.get(visitor);
  let tx = before?.call === call ? before.tx : null;
  if (tx) {
    const seen = await server.getTransaction(hashOf(tx));
    if (seen.status === rpc.Api.GetTransactionStatus.SUCCESS) return landed(visitor, tx, seen);
    if (seen.status === rpc.Api.GetTransactionStatus.FAILED || expired(tx, seen)) tx = null;
  }
  if (!tx) {
    const draft = await build(visitor, contract, method, args);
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
  return (
    auth.length === 1 &&
    entry?.credentials.type === "sorobanCredentialsSourceAccount" &&
    root?.type === "sorobanAuthorizedFunctionTypeContractFn" &&
    func.type === "hostFunctionTypeInvokeContract" &&
    root.contractFn.toXDR("base64") === func.invokeContract.toXDR("base64")
  );
}
