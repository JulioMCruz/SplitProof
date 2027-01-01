// All amounts are integer 10^-7 units. P&L is marked, not a subsequent sale.
import { hash } from "@stellar/stellar-sdk";
export type AuctionFill = { tick: number; paid: bigint; acquired: bigint };
export const unit = 10000000n;
const ceiling = (n: bigint, d: bigint) => (n + d - 1n) / d;
export function buyerCost(fill: AuctionFill, mark: bigint, carry = 0n, auctionCost = 0n) {
  const { tick, paid, acquired } = fill;
  if (
    !Number.isInteger(tick) ||
    tick < 1 ||
    tick > 200 ||
    paid < 85500000n ||
    paid > 10n * unit ||
    acquired !== (BigInt(tick) * unit) / 10n ||
    mark < 0n ||
    carry < 0n ||
    auctionCost < 0n
  )
    throw Error("Invalid buyer inputs");
  function position(cash: bigint, qty: bigint, cost: bigint) {
    const basis = cash + cost;
    return {
      cash,
      qty,
      basis,
      breakEven: ceiling(basis * unit, qty),
      value: (qty * mark) / unit,
      pnl: (qty * mark) / unit - basis,
    };
  }
  const vault = position(10n * unit, 20n * unit, carry);
  const auction = position(paid, acquired, auctionCost);
  const delta = vault.pnl - auction.pnl;
  const best =
    auction.pnl < 0n && vault.pnl < 0n ? "pass" : delta === 0n ? "tie" : delta > 0n ? "vault" : "auction";
  const priceDiff = auction.breakEven - vault.breakEven;
  // Compare the two actual lots. At tick 200 the quantities are the same.
  const extra = vault.qty - auction.qty;
  const parity =
    extra === 0n
      ? null
      : ceiling((vault.basis - auction.basis > 0n ? vault.basis - auction.basis : 0n) * unit, extra);
  return { vault, auction, delta, best, priceDiff, parity };
}
export function readCurve(input: string) {
  const digest = Array.from(hash(new TextEncoder().encode(input) as Parameters<typeof hash>[0]), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  if (digest !== "cdd325467b969732e1cd502133e09bfce2c3a199ecc1b390cc0dce5d545d9352")
    throw Error("Changed Blend reference");
  const [header, ...rows] = input.trimEnd().split("\n");
  if (header !== "tick,acquired,paid,shares" || rows.length !== 200) throw Error("Incomplete Blend sweep");
  return rows.map((row, i) => {
    const [t, acquired, paid, shares] = row.split(",").map(BigInt);
    const fill = { tick: i + 1, acquired, paid };
    if (t !== BigInt(i + 1) || shares !== 0n) throw Error("Invalid Blend outcome");
    buyerCost(fill, 0n);
    return fill;
  });
}
