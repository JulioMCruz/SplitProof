// A fund of its own on Stellar testnet, for the runs that need its issuer. The issuer of tFUND is a contract
// that only does what the demo asks for. Here it is an ordinary test account, with the same switches as the
// issuer of BENJI. The vault, SplitProof and the pool run the code of the other runs.

import { type Asset, Address, type AuthFlag, Networks, Operation, TransactionBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { FUND } from "./fund.ts";
import { createPool, openPool } from "./pool-alone.ts";
import { EXPLORER, STATUS, UNIT, create, newVisitor, patiently, read, send, server, type Visitor } from "./stage.ts";

/** The switches: approve every holder, freeze an account, take shares back. */
const SWITCHES = (1 | 2 | 8) as AuthFlag;

export const account = (address: string) => new Address(address).toScVal();
export const units = (amount: number) => nativeToScVal(BigInt(Math.round(amount * UNIT)), { type: "i128" });
const text = (value: string) => nativeToScVal(value, { type: "string" });
export const choice = (name: string, ...rest: xdr.ScVal[]) => xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...rest]);

/** A record for a contract, with the type of each field. */
export function record(fields: Record<string, [value: bigint | number | string, type: string | null]>) {
  const entries = Object.entries(fields);
  const values = entries.map(([key, [value, type]]) => [key, type ? value : new Address(String(value))]);
  const types = entries.map(([key, [, type]]) => [key, ["symbol", type]]);
  return nativeToScVal(Object.fromEntries(values), { type: Object.fromEntries(types) });
}

/** The same rules as in contracts/fund-stage/src/lib.rs. */
export const RULES = record({
  close_before: [0n, "u64"],
  max_count_age: [86_400n, "u64"],
  max_mark_age: [86_400n, "u64"],
  max_move_bps: [200, "u32"],
  max_price_age: [86_400n, "u64"],
  watch_for: [86_400n, "u64"],
});
export const draft = async ({ address }: Pick<Visitor, "address">, operation: xdr.Operation) =>
  new TransactionBuilder(await server.getAccount(address), { fee: "1000000", networkPassphrase: Networks.TESTNET })
    .addOperation(operation)
    .setTimeout(60)
    .build();

/** One operation that is not a call to a contract. */
export async function transact(who: Visitor, operation: xdr.Operation, prepare = false) {
  const tx = await draft(who, operation);
  const signed = await who.sign(prepare ? await server.prepareTransaction(tx) : tx);
  const { hash } = await patiently(() => server.sendTransaction(signed));
  const { status } = await server.pollTransaction(hash, { attempts: 30 });
  if (status !== "SUCCESS") throw new Error(`This transaction did not go through: ${EXPLORER}/tx/${hash}`);
}

export const call = <T = void>(who: Visitor, contract: string, method: string, ...args: xdr.ScVal[]) =>
  patiently(() => send<T>(who, contract, method, args));
export const request = (type: number, address: string, amount: number) =>
  record({ address: [address, null], amount: [BigInt(Math.round(amount * UNIT)), "i128"], request_type: [type, "u32"] });
export function submit(who: Visitor, pool: string, ...requests: xdr.ScVal[]) {
  const me = account(who.address);
  return call(who, pool, "submit", me, me, me, xdr.ScVal.scvVec(requests));
}

/** Somebody new, with the money of Stellar's test network. */
export const people = (count: number) =>
  Promise.all(Array.from({ length: count }, () => patiently(newVisitor))) as Promise<
    [Visitor, Visitor, Visitor, Visitor, Visitor, Visitor]
  >;

export type Place = Record<"token" | "vault" | "feed" | "oracle" | "pool", string>;
/** What the feed calls a share of the fund. */
export const shareOf = (asset: Asset) => choice("Other", xdr.ScVal.scvSymbol(asset.code));

/**
 * A fund with the switches of BENJI, its vault, a SplitProof that prices it, and a Blend pool that lends
 * dollars against it. `issuer` also announces the dividends, `keeper` runs the feed and is the guardian,
 * and `owner` opens the pool. With `waits` off, the price is the usual one instead of SplitProof's: the
 * value of a share, times the shares in a token of the vault.
 */
export async function openFund(
  { issuer, keeper, owner }: Record<"issuer" | "keeper" | "owner", Visitor>,
  asset: Asset,
  value: number,
  waits = true,
): Promise<Place> {
  const make = async (who: Visitor, wasm: string, ...args: xdr.ScVal[]) => {
    const salt = crypto.getRandomValues(new Uint8Array(32));
    return (await patiently(() => create(who, wasm, args, salt))).value;
  };
  const token = asset.contractId(Networks.TESTNET);
  const opened = transact(issuer, Operation.createStellarAssetContract({ asset }), true).then(() =>
    make(issuer, FUND.wasm.vault, account(token), account(issuer.address), units(0), text(`Vault ${asset.code}`), text(`v${asset.code}`)),
  );
  const [vault, [feed, oracle]] = await Promise.all([
    opened,
    make(keeper, deployment.wasm.demo_feed, account(keeper.address)).then(async (feed) => {
      const oracle = waits
        ? await make(keeper, FUND.wasm.splitproof_oracle, account(keeper.address), account(feed))
        : await make(keeper, FUND.wasm.demo_vault_price, account(feed), account(await opened), shareOf(asset));
      await call(keeper, feed, "set_price", choice("Stellar", account(FUND.usdc)), units(1));
      return [feed, oracle] as const;
    }),
  ]);
  await call(keeper, feed, "set_price", shareOf(asset), units(value));
  const pool = await createPool(owner, waits ? "With the vault" : "The vault alone", oracle);
  await openPool(owner, keeper, pool, vault, FUND.usdc);
  return { token, vault, feed, oracle, pool };
}

/** The guardian says what a token of the vault is worth, and SplitProof only takes it when it is right. */
export const list = (keeper: Visitor, { oracle, vault }: Place, asset: Asset, shares: bigint, price: number) =>
  call(
    keeper,
    oracle,
    "list",
    account(vault),
    shareOf(asset),
    choice("Vault"),
    RULES,
    record({ multiplier: [shares, "i128"], price: [BigInt(Math.round(price * UNIT)), "i128"] }),
  );

/** The switches come first: they only count for accounts that start to hold the shares after that. */
export const setSwitches = (issuer: Visitor) => transact(issuer, Operation.setOptions({ setFlags: SWITCHES }));

/** What SplitProof says that a token of the vault is worth, or why it says nothing. */
export async function look({ oracle, vault }: Pick<Place, "oracle" | "vault">) {
  const [found, status] = await Promise.all([
    patiently(() => read(oracle, "lastprice", [choice("Stellar", account(vault))])),
    patiently(() => read(oracle, "status", [account(vault)])),
  ]);
  return { price: found ? Number(found.price) / UNIT : null, status: STATUS[status]! };
}
