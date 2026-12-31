// Buys the prices of the real stocks from PerkOS PriceFeed with test money, the way any customer would,
// and posts them to a feed on testnet that checks who signed them. It needs no key.

import { Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { decodePaymentResponseHeader, wrapFetchWithPaymentFromConfig } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { USDC, buyOnStellar } from "./exchange.ts";
import { EXPLORER, ensureFunded, patiently, send, type Visitor } from "./stage.ts";
import { LIVE } from "./stocks.ts";

const PRICE_FEED = process.env.PRICE_FEED_URL ?? "https://pricefeed.perkos.xyz";
const NETWORK = "stellar:testnet";
/** Never pay more than this for one answer. */
const MOST = "$0.02";

export type Price = {
  symbol: string;
  token: string;
  signed: { asset: string; price: string; timestamp: number; signature: string };
};

async function buy(key: Keypair, single: boolean): Promise<{ prices: Price[]; receipt: string }> {
  const client = new ExactStellarScheme(createEd25519Signer(key.secret(), NETWORK));
  const pay = wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network: NETWORK, client }],
    spendControls: { maxAmountPerPayment: single ? "$0.001" : MOST },
  });
  const answer = await pay(`${PRICE_FEED}/v1/prices${single ? "/SPY" : ""}`, { signal: AbortSignal.timeout(60_000) });
  if (!answer.ok) throw new Error(`PriceFeed answered ${answer.status}: ${await answer.text()}`);
  const data = await answer.json();
  const prices: Price[] = single ? [data] : data.prices;
  if(single && (data.symbol !== "SPY" || data.signed?.asset !== "SPY"))throw Error("Unexpected instrument");
  const { transaction } = decodePaymentResponseHeader(answer.headers.get("payment-response")!);
  return { prices, receipt: transaction };
}

function post(visitor: Visitor, prices: Price[]) {
  const signed = prices.map(({ signed: { asset, price, signature, timestamp } }) => {
    const value = {
      asset,
      price: BigInt(price),
      signature: Buffer.from(signature, "hex"),
      timestamp: BigInt(timestamp),
    };
    return nativeToScVal(value, {
      type: {
        asset: ["symbol", "symbol"],
        price: ["symbol", "i128"],
        signature: ["symbol", "bytes"],
        timestamp: ["symbol", "u64"],
      },
    });
  });
  return send<number>(visitor, LIVE.feed, "post", [xdr.ScVal.scvVec(signed)], false);
}

/** Buy the prices of now from a new account, and post them. */
export async function bringPrices(say: (line: string) => void, single = false): Promise<Price[]> {
  const key = Keypair.random();
  const visitor: Visitor = {
    address: key.publicKey(),
    sign: (tx) => {
      tx.sign(key);
      return tx;
    },
  };
  await patiently(() => ensureFunded(visitor));
  // Trade a little test XLM for the test dollars the price is paid in.
  await buyOnStellar(visitor, [{ asset: USDC, amount: "0.1", most: "10" }]);
  const { prices, receipt } = await buy(key,single);
  say(`Bought ${prices.length} prices from ${PRICE_FEED} for $${single?"0.001":"0.01"}: ${EXPLORER}/tx/${receipt}`);
  const posted = await patiently(() => post(visitor, prices));
  say(`Posted ${posted.value} of them to Stellar: ${EXPLORER}/tx/${posted.hash}`);
  return prices;
}
