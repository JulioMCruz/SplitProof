// A full Blend v2 liquidation of one debt and one asset. Work in integer
// shares at the fixture's opening exchange rate. Execution uses the live rate.
export const bid = 48_969_057n,
  quantity = 1_376_988n;
export const controlPrincipal = 70_000_000n;
export const cappedPrincipal = (((bid * 95n) / 100n) * 9n) / 10n;
export function projectFill(principal: bigint, tick: number) {
  if (principal <= 0n || !Number.isSafeInteger(tick) || tick < 1 || tick > 399)
    throw Error("Outside auction window");
  const shares = (principal * BigInt(Math.min(200, 400 - tick)) + 199n) / 200n;
  const lot = (quantity * BigInt(Math.min(200, tick))) / 200n;
  const proceeds = (bid * lot) / quantity;
  const ready = proceeds * 100n >= shares * 101n;
  return { lot, shares, proceeds, ready, uncovered: ready ? principal - shares : null };
}
export function firstBid(principal: bigint) {
  for (let tick = 1; tick < 400; tick++) if (projectFill(principal, tick).ready) return tick;
  throw Error("No eligible fill");
}
