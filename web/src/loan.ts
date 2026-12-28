// Takes a real loan in the live pool on testnet: `npm run loan`. A throwaway account puts up one test
// SNDK token, borrows Circle's test dollars at the price of today, pays them back and takes its stock
// home. Anyone can run it, and it needs no key. With `--keep` it leaves the loan open.

import { Address, Asset, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { USDC, buyOnStellar } from "./exchange.ts";
import { EXPLORER, UNIT, newVisitor, patiently, refusal, send } from "./stage.ts";
import { lends, livePool } from "./pool.ts";
import { LIVE } from "./stocks.ts";

const SUPPLY_COLLATERAL = 2;
const WITHDRAW_COLLATERAL = 3;
const BORROW = 4;
const REPAY = 5;

const keep = process.argv.includes("--keep");
const loan = keep ? 250 : 100;

const visitor = await patiently(newVisitor);
const me = new Address(visitor.address).toScVal();
const submit = (...requests: [type: number, asset: string, amount: number][]) => [
  me,
  me,
  me,
  xdr.ScVal.scvVec(
    requests.map(([type, asset, amount]) =>
      nativeToScVal(
        {
          address: new Address(asset),
          amount: BigInt(Math.round(amount * UNIT)),
          request_type: type,
        },
        {
          type: {
            address: ["symbol", null],
            amount: ["symbol", "i128"],
            request_type: ["symbol", "u32"],
          },
        },
      ),
    ),
  ),
];
const dollars = (value: number) => `$${value.toFixed(2)}`;

const { count, token, status } = await livePool();
if (token === null) throw new Error(`SplitProof is ${status}, so the pool lends nothing now.`);
const share = token / count;
console.log(`1 SNDK token = ${count} shares x ${dollars(share)} = ${dollars(token)}`);
console.log(`The pool lends up to ${dollars(lends(token))} on it.`);
console.log(`Priced as a single share, it would be ${dollars(lends(share))}.\n`);

// One token of stock, and a dollar for the interest.
await buyOnStellar(visitor, [
  { asset: new Asset("SNDK", LIVE.issuer), amount: "1", most: "110" },
  { asset: USDC, amount: "1", most: "10" },
]);
const opened = await patiently(() =>
  send(
    visitor,
    LIVE.pool,
    "submit",
    submit([SUPPLY_COLLATERAL, LIVE.stock, 1], [BORROW, LIVE.usdc, loan]),
  ),
);
console.log(`Borrowed ${dollars(loan)}: ${EXPLORER}/tx/${opened.hash}`);

const more = Math.ceil(lends(token) - loan) + 1;
const answer = await patiently(() =>
  refusal(visitor, LIVE.pool, "submit", submit([BORROW, LIVE.usdc, more])),
);
if (answer !== "not-enough-collateral") throw new Error(`The pool answered "${answer}".`);
console.log(`Asked for ${dollars(more)} more, just past the limit: refused.`);

if (keep) {
  console.log(`Borrower ${visitor.address}`);
} else {
  const closed = await patiently(() =>
    send(
      visitor,
      LIVE.pool,
      "submit",
      submit([REPAY, LIVE.usdc, loan + 1], [WITHDRAW_COLLATERAL, LIVE.stock, 1]),
    ),
  );
  console.log(`Paid back, stock returned: ${EXPLORER}/tx/${closed.hash}`);
}
