// Looks after the live oracle on testnet: `npm run keep`. It needs no key. For another SplitProof, give
// its address and its registry's. It fails when a stock needs its guardian, so that whoever runs it on
// a schedule gets to know.

import { keep } from "./keeper.ts";
import { EXPLORER, newVisitor, patiently } from "./stage.ts";
import { LIVE, REGISTRY, STAND_IN, STOCKS, listedStocks } from "./stocks.ts";

const [oracle = LIVE.oracle, registry = REGISTRY] = process.argv.slice(2);
const tokens = await listedStocks(oracle);
const done = await keep(await patiently(newVisitor), oracle, registry, tokens);

for (const { token, status, duty, sent } of done) {
  if (duty === "nothing") continue;
  const stock = [...STOCKS, STAND_IN].find(({ stellar }) => stellar === token);
  const what = sent
    ? `Sent "${duty}": ${EXPLORER}/tx/${sent.hash}`
    : duty === "call"
      ? "It needs its guardian."
      : "Nothing to do but wait.";
  console.log(`${stock?.symbol ?? token} was "${status}". ${what}`);
}
const count = (duty: string) => done.filter((one) => one.duty === duty).length;
console.log(`${tokens.length} stocks, ${count("nothing")} of them open with nothing to do.`);
if (count("call") > 0) process.exitCode = 1;
