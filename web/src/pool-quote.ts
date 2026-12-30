import { Address, xdr } from "@stellar/stellar-sdk";
import { STOCKS, fromRegistry, fromRobinhoodChain, LIVE, REGISTRY, type Count } from "./stocks.ts";
import { read } from "./stage.ts";
import { inspect, reportDeadline, MAX_AGE, type Entry } from "./watch.ts";

export const now = () => Math.floor(Date.now() / 1000);
export type Inputs = { tokens: string; ltv: string; debt: string };
export type Observation = {
  symbol: string;
  origin: Count;
  copy: Entry;
  price: bigint | null;
  priceAt: number | null;
  observed: number;
};
export const defaultInputs = { tokens: "10", ltv: "70", debt: "0" };
const unit = 10_000_000n;

export async function observe(symbol: string): Promise<Observation> {
  const stock = STOCKS.find(s => s.symbol === symbol);
  if (!stock) throw new Error("Unknown asset");
  const started = now();
  const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"),new Address(stock.stellar).toScVal()]);
  const [source,registry,value] = await Promise.all([
    fromRobinhoodChain([stock]), fromRegistry([stock]), read(LIVE.oracle,"lastprice",[asset])
  ]);
  if (source.length !== 1 || registry.length !== 1 || now() - started > 20) throw new Error("Incomplete read");
  return {symbol, origin:source[0], copy:registry[0], price:value?.price ?? null,
    priceAt:value ? Number(value.timestamp) : null, observed:started};
}

function parse(s: string, digits: number) {
  if (!/^\d{1,9}(\.\d+)?$/.test(s)) throw new Error("Invalid amount");
  const [whole, fraction = ""] = s.split(".");
  if (fraction.length > digits) throw new Error("Excess precision");
  return BigInt(whole + fraction.padEnd(digits,"0"));
}
export function quote(data: Observation, inputs: Inputs, time = now(), maxPriceAge = 86400) {
  const stock = STOCKS.find(s => s.symbol === data.symbol);
  if (!stock) throw new Error("Unknown asset");
  const reading = inspect(stock.symbol,data.origin,data.copy,time);
  const {observed, priceAt, price} = data;
  const countExpiry = data.copy.checkedAt + MAX_AGE;
  const expires = Math.min(observed + 60, countExpiry, reportDeadline(data.copy.checkedAt), (priceAt ?? 0) + maxPriceAge);
  const meta = { network:"testnet", symbol:stock.symbol, sourceContract:stock.origin, stellar:stock.stellar,
    oracle: LIVE.oracle, registry:REGISTRY, observed, reading, priceAt, priceUnits:price?.toString() ?? null,
    decimals:7, inputs, expiresAt:priceAt ? expires : null };
  const hold = (reason: string) => ({...meta, state:"hold" as const, reason, collateralCents:null,
    limitCents:null, availableCents:null});
  if (!Number.isSafeInteger(time) || !Number.isSafeInteger(observed) || observed > time || time - observed >= 60)
    return hold("Reading expired. Refresh before quoting.");
  if (![300,1800,86400].includes(maxPriceAge)) return hold("Invalid price age policy.");
  if (priceAt && time >= priceAt + maxPriceAge) return hold("Price exceeds the selected age limit.");
  if (reading.level !== "match") return hold(reading.reason);
  if (!price || price < 0n || !priceAt || !Number.isSafeInteger(priceAt) || priceAt > time + 5 ||
      data.copy.checkedAt > time + 5 || time >= expires) return hold("No current testnet quote. Check price and count freshness.");
  try {
    const tokens = parse(inputs.tokens,7);
    const debt = parse(inputs.debt,2);
    const percent = parse(inputs.ltv,2);
    if (tokens === 0n || percent === 0n || percent > 10000n) throw new Error();
    const collateral = price * tokens * 100n / (unit * unit);
    const limit = collateral * percent / 10000n;
    return {...meta, state:"estimate" as const, reason: debt >= limit ? "No remaining capacity at this LTV." :
      "Counts match. Confirm pool rules and liquidity before lending.", collateralCents:collateral.toString(),
      limitCents:limit.toString(), availableCents:(limit > debt ? limit - debt : 0n).toString()};
  } catch {
    return hold("Enter positive tokens, LTV above 0 through 100%, and nonnegative debt.");
  }
}
export type Quote = ReturnType<typeof quote>;

// A capacity comparison is advisory. It cannot turn a hold into a quote.
export function compareRequest(q: Quote, amount: string) {
  try {
    const asked = parse(amount, 2);
    if (asked <= 0n) throw Error();
    if (q.state === "hold") return {state:"hold",requestedCents:asked.toString(),differenceCents:null};
    const delta = BigInt(q.availableCents) - asked;
    return {state: delta < 0n ? "above" : "within", requestedCents:asked.toString(),
      differenceCents:(delta < 0n ? -delta : delta).toString()};
  } catch {
    return {state:"invalid", requestedCents:null, differenceCents:null};
  }
}
