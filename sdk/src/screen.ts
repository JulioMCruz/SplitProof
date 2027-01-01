import { poolRequests, type PoolBook } from "./pool-exposure.ts";
import { units } from "./exit-model.ts";

// Mirror the first-borrower preview only. The caller verifies the book, borrower
// order and certified funding independently. This never grants a ticket.
export function firstScreen(book: PoolBook, shockBps: number, certified: bigint) {
  if (book.positions.length !== 3 || typeof certified !== "bigint" || certified < 0n ||
      certified >= 1n << 127n) throw Error("Expected three positions and a non-negative certified i128");
  const [r] = poolRequests({ ...book, shockBps }, [{account: book.positions[0].account, requested: "0"}]).results;
  const account = units(r.accountRoom);
  const group = BigInt(r.sharedRoom.replace(".", ""));
  const half = certified / 2n;
  const funded = half === 0n ? 0n : half > 35000000n ? 35000000n : half - 1n;
  const ceiling = [account,group,funded].reduce((a,b)=>a<b?a:b);
  return {account, group, funded, ceiling};
}
