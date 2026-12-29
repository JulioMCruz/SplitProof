// Takes a real loan in the live pool on testnet: `npm run loan`. Anyone can run it, and it needs no
// key. With `--keep` it leaves the loan open. `POOL=C...` is for a pool of your own from `make pool`.

import { borrow, dollars } from "./borrow.ts";
import { lends, livePool } from "./pool.ts";
import { EXPLORER } from "./stage.ts";

const keep = process.argv.includes("--keep");
const { count, token, status } = await livePool();
if (token === null) throw new Error(`SplitProof is ${status}, so the pool lends nothing now.`);
const share = token / count;
console.log(`1 SNDK token = ${count} shares x ${dollars(share)} = ${dollars(token)}`);
console.log(`The pool lends up to ${dollars(lends(token))} on it.`);
console.log(`Priced as a single share, it would be ${dollars(lends(share))}.\n`);

const events = borrow(token, keep ? 250 : 100, keep, process.env.POOL);
let next = await events.next();
for (; !next.done; next = await events.next()) {
  const { say, hash } = next.value;
  console.log(`${say}: ${EXPLORER}/tx/${hash}`);
}
if (keep) console.log(`Borrower ${next.value}`);
