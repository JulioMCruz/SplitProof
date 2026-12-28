// Brings real prices to SplitProof on testnet: `npm run prices`. It buys them from PerkOS PriceFeed with
// test money, the way any customer would, and posts them to a feed that checks who signed them. Then it
// asks SplitProof what a whole token is worth, and compares that with Robinhood's own quote. Anyone can
// run it, and it needs no key.

import { bringPrices } from "./buyer.ts";
import { UNIT } from "./stage.ts";
import {
  REGISTRY,
  STAND_IN,
  STOCKS,
  fromRegistry,
  fromSplitProof,
  listedStocks,
  quotes,
  shares,
} from "./stocks.ts";

const listings = process.argv.includes("--listings");
const say = (line: string) => (listings ? console.error(line) : console.log(line));

const prices = await bringPrices(say);
say("");

const counts = await fromRegistry();
const listed = listings ? [] : await listedStocks();
const stocks = STOCKS.flatMap((stock, index) => {
  const price = prices.find(({ symbol }) => symbol === stock.symbol);
  return price && (listings || listed.includes(stock.stellar)) ? [{ ...stock, price, count: counts[index]!.now }] : [];
});

if (listings) {
  // What the guardian has to say to list each stock, for scripts/live.sh.
  const sndk = stocks.find(({ symbol }) => symbol === STAND_IN.symbol);
  const all = sndk ? [...stocks, { ...sndk, stellar: STAND_IN.stellar }] : stocks;
  for (const { symbol, stellar, price, count } of all) {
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
  if (known.length > 0)
    console.log(`Half of them are within ${(100 * middle).toFixed(2)}% of Robinhood's own quote.`);
  // Around a split no price is the right answer. `npm run keep` says what is due.
}
