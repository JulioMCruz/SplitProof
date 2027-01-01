import { poolExposure, poolRequests, type PoolBook } from "../../sdk/src/pool-exposure.ts";
import { decimal, units } from "../../sdk/src/exit-model.ts";

// Replay only. Hold prices, debt, collateral and individual quotes constant.
// The only variable is the proceeds of selling all three positions together.
export function depthTest(source: PoolBook, account: string, requested: string, cutBps: number) {
  if (!Number.isInteger(cutBps) || cutBps < 0 || cutBps > 9900) throw Error("Invalid depth cut");
  if (!/^\d{1,9}(\.\d{1,7})?$/.test(requested) || units(requested) === 0n)
    throw Error("Enter a positive USDC amount with up to seven decimal places.");
  const saved = {...source, shockBps: 0};
  const run = (bps: number) => {
    const together = decimal(units(saved.together) * BigInt(10000 - bps) / 10000n);
    const book = {...saved, together};
    const result = poolRequests(book, [{account, requested}]).results[0];
    const {debt, valuation, exit, deficit} = poolExposure({...book, requested});
    return {together, debt, valuation, exit, deficit, ...result};
  };
  const reference = run(0);
  const scenario = run(cutBps);
  // First whole basis point at which this exact request no longer fits.
  let low = 0, high = 9901;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (run(middle).decision === "WITHIN_SCREEN") low = middle + 1;
    else high = middle;
  }
  return {advisoryOnly:true, simulated:true, cutBps, priceShockBps:0, xlmPrice:saved.xlmPrice,
    firstRejectedBps: low > 9900 ? null : low, reference, scenario};
}
