// What the wrong price costs. Runs the 4-for-1 split, starts the liquidation that the pool without
// SplitProof allows, waits for Blend's auction to reach full price and takes it: `npm run auction`,
// about 20 minutes.

import { Address, nativeToScVal, xdr, type Keypair } from "@stellar/stellar-sdk";
import {
  EXPLORER,
  STAGE,
  UNIT,
  announce,
  look,
  newVisitor,
  open,
  publish,
  send,
  strike,
} from "./stage.ts";

const FILL_LIQUIDATION = 6;
const REPAY = 5;
const WITHDRAW_COLLATERAL = 3;
/** Blend offers the whole loan at par this many ledgers after the auction starts. */
const LEDGERS_TO_PAR = 200;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function request(type: number, address: string, amount: bigint): xdr.ScVal {
  return nativeToScVal(
    { address: new Address(address), amount, request_type: type },
    {
      type: {
        address: ["symbol", "address"],
        amount: ["symbol", "i128"],
        request_type: ["symbol", "u32"],
      },
    },
  );
}

async function ledger(): Promise<number> {
  const response = await fetch("https://horizon-testnet.stellar.org/");
  return ((await response.json()) as { core_latest_ledger: number }).core_latest_ledger;
}

async function take(bidder: Keypair, pool: string, stock: string, usd: string) {
  const who = new Address(bidder.publicKey()).toScVal();
  const requests = xdr.ScVal.scvVec([
    request(FILL_LIQUIDATION, STAGE, 100n),
    request(REPAY, usd, BigInt(2_100 * UNIT)),
    request(WITHDRAW_COLLATERAL, stock, BigInt(10 * UNIT)),
  ]);
  return send(bidder, pool, "submit", [who, who, who, requests]);
}

async function balance(who: Keypair, token: string): Promise<number> {
  const id = new Address(who.publicKey()).toScVal();
  const { value } = await send<bigint>(who, token, "balance", [id]);
  return Number(value) / UNIT;
}

const link = (hash: string) => `${EXPLORER}/tx/${hash}`;

const bidder = await newVisitor();
const { value: scene } = await open(bidder);
const { value: at } = await announce(bidder, "split", 25);
while ((await look(bidder)).now < at) await sleep(2_000);
await publish(bidder);
const struck = await strike(bidder);
const start = await ledger();
console.log(`Liquidation started: ${link(struck.hash)}`);

const dollarsBefore = await balance(bidder, scene.usd);
while ((await ledger()) < start + LEDGERS_TO_PAR) await sleep(15_000);
const taken = await take(bidder, scene.plain, scene.stock, scene.usd);
const paid = dollarsBefore - (await balance(bidder, scene.usd));
const shares = await send<bigint>(bidder, scene.stock, "shares_of", [
  new Address(bidder.publicKey()).toScVal(),
]);
const got = (Number(shares.value) / UNIT) * (await look(bidder)).sharePrice;
console.log(`Liquidation taken:   ${link(taken.hash)}`);
console.log(`The bidder paid $${paid.toFixed(2)} and got $${got.toFixed(2)} of stock.`);
console.log(`The same loan in the pool with SplitProof: ${JSON.stringify((await look(bidder)).guarded)}`);
