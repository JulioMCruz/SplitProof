// Compares the registry on testnet with Robinhood Chain, stock by stock: `npm run stocks`. It needs no
// key. Then it multiplies the registry's count by the price of one share, and compares that with what
// Robinhood says a whole token is worth. Last, it asks Stellar's main network who can hold the tokens.

import { mainnet } from "./mainnet.ts";
import {
  STOCKS,
  fromRegistry,
  fromRobinhoodChain,
  isOne,
  quotes,
  shares,
} from "./stocks.ts";

const origin = await fromRobinhoodChain();

const [registry, prices] = await Promise.all([fromRegistry(), quotes(STOCKS)]);
let different = 0;
let furthest = 0;
const line = (cells: string[]) =>
  console.log(cells.map((cell, index) => (index ? cell.padStart(17) : cell.padEnd(6))).join(""));
line(["", "Robinhood Chain", "Registry", "One share", "x registry", "One token"]);
STOCKS.forEach(({ symbol }, index) => {
  const [there, here, quote] = [origin[index]!, registry[index]!, prices[index]!];
  const same =
    there.now === here.now && there.next === here.next && there.effectiveAt === here.effectiveAt;
  if (!same) different++;
  const [share, token] = [Number(quote.bid), Number(quote.tokenBid)];
  const ours = share * shares(here.now);
  furthest = Math.max(furthest, Math.abs(ours / token - 1));
  const counts = [String(shares(there.now)), same ? String(shares(here.now)) : "DIFFERENT"];
  line([symbol, ...counts, ...[share, ours, token].map((value) => `$${value.toFixed(2)}`)]);
});
const moved = origin.filter((count) => !isOne(count)).length;
console.log(`\n${moved} of ${STOCKS.length} stand for something other than one share.`);
console.log(different ? `${different} differ.` : "The registry says the same about all of them.");
const agree = furthest < 0.0001;
console.log(
  agree
    ? "One share x registry is what Robinhood quotes for one token, for all of them."
    : `One share x registry is up to ${(100 * furthest).toFixed(2)}% away from Robinhood's token price.`,
);
const { open, held, balances, stock, fund, sameCode } = await mainnet();
console.log(
  `On Stellar's main network a contract can hold ${open} of ${STOCKS.length} with nobody's approval. ` +
    `${held} are in contracts today, in ${balances} balances.\n` +
    `Blend's own pool there ${stock ? "may" : "may not"} hold the SanDisk token, and ${fund ? "may" : "may not"} hold BENJI. ` +
    `It runs ${sameCode ? "the same code as" : "other code than"} the pools of the demo.`,
);
if (different || !agree) process.exitCode = 1;
