// Brings real prices to SplitProof on testnet: `npm run prices`. It buys them from PerkOS PriceFeed with
// test money, the way any customer would, and posts them to a feed that checks who signed them. Then it
// asks SplitProof what a whole token is worth, and compares that with Robinhood's own quote. Anyone can
// run it, and it needs no key.

import {
  Asset,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { decodePaymentResponseHeader, wrapFetchWithPaymentFromConfig } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { EXPLORER, UNIT, ensureFunded, patiently, send, type Visitor } from "./stage.ts";
import {
  LIVE_FEED,
  REGISTRY,
  STOCKS,
  fromRegistry,
  fromSplitProof,
  quotes,
  shares,
} from "./stocks.ts";

const PRICE_FEED = process.env.PRICE_FEED_URL ?? "https://pricefeed.perkos.xyz";
const NETWORK = "stellar:testnet";
const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
/** Never pay more than this for one answer. */
const MOST = "$0.02";

type Price = {
  symbol: string;
  token: string;
  signed: { asset: string; price: string; timestamp: number; signature: string };
};

const key = Keypair.random();
const visitor: Visitor = {
  address: key.publicKey(),
  sign: (tx) => {
    tx.sign(key);
    return tx;
  },
};

/** Trade a little test XLM for the test dollars the price is paid in. */
async function getDollars() {
  const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
  const swap = Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(),
    sendMax: "10",
    destination: visitor.address,
    destAsset: USDC,
    destAmount: "0.1",
    path: [],
  });
  const tx = new TransactionBuilder(await horizon.loadAccount(visitor.address), {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.changeTrust({ asset: USDC }))
    .addOperation(swap)
    .setTimeout(60)
    .build();
  tx.sign(key);
  await horizon.submitTransaction(tx);
}

async function buy(): Promise<{ prices: Price[]; receipt: string }> {
  const client = new ExactStellarScheme(createEd25519Signer(key.secret(), NETWORK));
  const pay = wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network: NETWORK, client }],
    spendControls: { maxAmountPerPayment: MOST },
  });
  const answer = await pay(`${PRICE_FEED}/v1/prices`, { signal: AbortSignal.timeout(60_000) });
  if (!answer.ok) throw new Error(`PriceFeed answered ${answer.status}: ${await answer.text()}`);
  const { prices } = (await answer.json()) as { prices: Price[] };
  const { transaction } = decodePaymentResponseHeader(answer.headers.get("payment-response")!);
  return { prices, receipt: transaction };
}

function post(prices: Price[]) {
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
  return send<number>(visitor, LIVE_FEED, "post", [xdr.ScVal.scvVec(signed)], false);
}

const listings = process.argv.includes("--listings");
const say = (line: string) => (listings ? console.error(line) : console.log(line));

await patiently(() => ensureFunded(visitor));
await getDollars();
const { prices, receipt } = await buy();
say(`Bought ${prices.length} prices from ${PRICE_FEED} for $0.01: ${EXPLORER}/tx/${receipt}`);
const posted = await patiently(() => post(prices));
say(`Posted ${posted.value} of them to Stellar: ${EXPLORER}/tx/${posted.hash}\n`);

const counts = await fromRegistry();
const stocks = STOCKS.flatMap((stock, index) => {
  const price = prices.find(({ symbol }) => symbol === stock.symbol);
  return price ? [{ ...stock, price, count: counts[index]!.now }] : [];
});

if (listings) {
  // What the guardian has to say to list each stock, for scripts/live.sh.
  for (const { symbol, stellar, price, count } of stocks) {
    const token = (BigInt(price.signed.price) * count) / 10n ** 18n;
    const expected = { multiplier: String(count), price: String(token) };
    const parts = [{ Other: price.signed.asset }, { Registry: REGISTRY }, expected];
    console.log(symbol, stellar, ...parts.map((part) => JSON.stringify(part)));
  }
} else {
  const [values, bids] = await Promise.all([fromSplitProof(stocks), quotes(stocks)]);
  const line = (cells: string[]) =>
    console.log(cells.map((cell, index) => (index ? cell.padStart(14) : cell.padEnd(6))).join(""));
  line(["", "One share", "x shares", "SplitProof", "Robinhood"]);
  const apart = stocks.map(({ symbol, price, count }, index) => {
    const [value, bid] = [values[index]?.dollars ?? null, Number(bids[index]!.tokenBid)];
    const share = `$${(Number(price.signed.price) / UNIT).toFixed(2)}`;
    const ours = value === null ? "no price" : `$${value.toFixed(2)}`;
    line([symbol, share, String(shares(count)), ours, `$${bid.toFixed(2)}`]);
    return value === null ? null : Math.abs(value / bid - 1);
  });
  const known = apart.filter((one) => one !== null).sort((a, b) => a - b);
  const middle = known[Math.floor(known.length / 2)] ?? 0;
  console.log(`\nSplitProof gives a price for ${known.length} of ${stocks.length}.`);
  console.log(`Half of them are within ${(100 * middle).toFixed(2)}% of Robinhood's own quote.`);
  if (known.length < stocks.length) process.exitCode = 1;
}
