// The whole demo in a terminal, with real transactions on Stellar testnet: `npm run demo`.

import type { Keypair } from "@stellar/stellar-sdk";
import { MORE } from "./run.ts";
import {
  EXPLORER,
  announce,
  borrow,
  look,
  newVisitor,
  open,
  publish,
  reopen,
  strike,
  type Loan,
  type SplitKind,
} from "./stage.ts";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const usd = (value: number) => `$${value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const value = (loan: Loan) =>
  loan.price === null ? "no price, pool on hold" : usd(loan.price * loan.collateral);

async function untilEffective(visitor: Keypair, at: number) {
  while ((await look(visitor)).now < at) await sleep(2_000);
}

async function run(kind: SplitKind): Promise<string[]> {
  const out = [kind === "split" ? "4-for-1 split" : "1-for-10 reverse split"];
  const step = (text: string, hash: string) => out.push(`  ${text}\n    ${EXPLORER}/tx/${hash}`);

  const visitor = await newVisitor();
  const opened = await open(visitor);
  step("Two Blend pools, the same loan in each: $4,000 of stock, $2,000 borrowed", opened.hash);

  const announced = await announce(visitor, kind, 25);
  step("Issuer announces the split", announced.hash);
  await untilEffective(visitor, announced.value);

  step("Feed publishes the new price of one share", (await publish(visitor)).hash);
  let view = await look(visitor);
  out.push(`  One token now stands for ${view.sharesPerToken} shares at ${usd(view.sharePrice)}`);
  out.push(`  Collateral without SplitProof: ${value(view.plain)}`);
  out.push(`  Collateral with SplitProof:    ${value(view.guarded)}`);

  const attempt = kind === "split" ? "Liquidate both loans" : "Borrow $20,000 more from both";
  const first = await strike(visitor);
  step(`${attempt}: without ${first.value.plain}, with ${first.value.guarded}`, first.hash);

  step("SplitProof checks the numbers and reopens", (await reopen(visitor, opened.value)).hash);
  view = await look(visitor);
  out.push(`  Collateral with SplitProof:    ${value(view.guarded)}`);

  const second = await strike(visitor);
  step(`Try again: ${second.value.guarded}`, second.hash);

  const third = await borrow(visitor, MORE);
  step(
    `Borrow $${MORE} more from both: without ${third.value.plain}, with ${third.value.guarded}`,
    third.hash,
  );

  const wanted = kind === "split" ? "healthy-loan" : "not-enough-collateral";
  const held =
    first.value.plain === "went-through" &&
    first.value.guarded === "no-price" &&
    second.value.guarded === wanted &&
    third.value.guarded === "went-through";
  if (!held) throw new Error(`${out.join("\n")}\n  Unexpected answer from a pool.`);
  return out;
}

console.log("Running both demos on Stellar testnet. This takes about a minute.\n");
const results = await Promise.allSettled([run("split"), run("reverse")]);
for (const result of results) {
  if (result.status === "fulfilled") console.log(`${result.value.join("\n")}\n`);
  else {
    console.error(String(result.reason));
    process.exitCode = 1;
  }
}
