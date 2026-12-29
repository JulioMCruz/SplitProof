// One whole loan in the live pool, or in one of your own, for the page and for `npm run loan`. A throwaway account puts up one
// test SNDK token, borrows Circle's test dollars at the price of today, pays them back and takes its
// stock home. It needs no key.

import { Address, Asset, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { USDC, buyOnStellar } from "./exchange.ts";
import { lends } from "./pool.ts";
import { UNIT, newVisitor, patiently, refused, send } from "./stage.ts";
import { LIVE } from "./stocks.ts";

const SUPPLY_COLLATERAL = 2;
const WITHDRAW_COLLATERAL = 3;
const BORROW = 4;
const REPAY = 5;

/** Something that happened, and its transaction. */
export type Event = { say: string; hash: string };
type Request = [type: number, asset: string, amount: number];

export const dollars = (value: number) => `$${value.toFixed(2)}`;

/** Take a loan on one token worth `token` dollars. With `keep` it stays open, and the borrower is returned. */
export async function* borrow(token: number, loan: number, keep = false, pool = LIVE.pool): AsyncGenerator<Event, string> {
  const visitor = await patiently(newVisitor);
  const me = new Address(visitor.address).toScVal();
  const submit = (...requests: Request[]) => [
    me,
    me,
    me,
    xdr.ScVal.scvVec(requests.map(toScVal)),
  ];
  const ask = (...requests: Request[]) =>
    patiently(() => send(visitor, pool, "submit", submit(...requests)));

  // One token of stock, and a dollar for the interest.
  await buyOnStellar(visitor, [
    { asset: new Asset("SNDK", LIVE.issuer), amount: "1", most: "110" },
    { asset: USDC, amount: "1", most: "10" },
  ]);
  const opened = await ask([SUPPLY_COLLATERAL, LIVE.stock, 1], [BORROW, LIVE.usdc, loan]);
  yield { say: `Borrowed ${dollars(loan)}`, hash: opened.hash };

  const more = Math.ceil(lends(token) - loan) + 1;
  const { hash, value } = await patiently(() =>
    refused(visitor, pool, "submit", submit([BORROW, LIVE.usdc, more]), submit([BORROW, LIVE.usdc, 1])),
  );
  if (value !== "not-enough-collateral") throw new Error(`The pool answered "${value}".`);
  yield { say: `Asked for ${dollars(more)} more, just past the limit: refused`, hash };
  if (keep) return visitor.address;

  const closed = await ask([REPAY, LIVE.usdc, loan + 1], [WITHDRAW_COLLATERAL, LIVE.stock, 1]);
  yield { say: "Paid back, stock returned", hash: closed.hash };
  return visitor.address;
}

const toScVal = ([type, asset, amount]: Request) =>
  nativeToScVal(
    {
      address: new Address(asset),
      amount: BigInt(Math.round(amount * UNIT)),
      request_type: type,
    },
    { type: { address: ["symbol", null], amount: ["symbol", "i128"], request_type: ["symbol", "u32"] } },
  );
