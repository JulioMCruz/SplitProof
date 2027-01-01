import { decimal, units } from "./exit-model.ts";

export type PoolExposure = {
  positions: { account: string; xlm: string; debt: string; quote: string }[];
  together: string;
  xlmPrice: string;
  usdcPrice: string;
  collateralFactor: number;
  liabilityFactor: number;
  shockBps: number;
  requested: string;
};
// Values in 7 decimals. This prices the sampled liabilities only. Never grant
// credit from a path quote: a binding, funded order is a separate requirement.
export function poolExposure(input: PoolExposure) {
  const { positions, together, xlmPrice, usdcPrice, shockBps, requested } = input;
  function read(v: string, zero = false) {
    if (typeof v !== "string" || !/^\d{1,12}(?:\.\d{1,7})?$/.test(v) || (!zero && units(v) === 0n))
      throw Error("Invalid pool amount");
    return units(v);
  }
  function fraction(v: number, max = 10000000) {
    if (!Number.isInteger(v) || v < 0 || v > max) throw Error("Invalid rate");
    return BigInt(v);
  }
  if (
    !Array.isArray(positions) ||
    !positions.length ||
    positions.length > 10 ||
    positions.some(
      (p) => typeof p.account !== "string" || !p.account.trim() || p.account !== p.account.trim(),
    ) ||
    new Set(positions.map((p) => p.account)).size !== positions.length
  )
    throw Error("Expected distinct positions");
  const cf = fraction(input.collateralFactor),
    lf = fraction(input.liabilityFactor),
    factor = 10000n - fraction(shockBps, 10000);
  const aggregate = (k: "xlm" | "debt" | "quote") => positions.reduce((a, b) => a + read(b[k]), 0n);
  const separate = aggregate("quote"),
    combined = read(together),
    debt = aggregate("debt"),
    loan = read(requested, true);
  const value = (aggregate("xlm") * read(xlmPrice)) / read(usdcPrice);
  const conservative = cf * lf < 70000000000000n ? cf * lf : 70000000000000n;
  const valuation = (((value * factor) / 10000n) * conservative) / 100000000000000n;
  const exit = (((((combined * factor) / 10000n) * 95n) / 100n) * 9n) / 10n;
  const cap = valuation < exit ? valuation : exit;
  // A surplus in B's account cannot repair a shortfall in A's account.
  let localDebtGap = 0n,
    localRoom = 0n,
    flagged = 0;
  const accounts = positions.map((p) => {
    const value =
      (((((read(p.xlm) * read(xlmPrice)) / read(usdcPrice)) * factor) / 10000n) * conservative) /
      100000000000000n;
    const depth = (((((read(p.quote) * factor) / 10000n) * 95n) / 100n) * 9n) / 10n;
    const ceiling = value < depth ? value : depth;
    const delta = ceiling - read(p.debt);
    if (delta < 0n) {
      localDebtGap -= delta;
      flagged++;
    } else localRoom += delta;
    return { account: p.account, limit: decimal(ceiling), shortfall: decimal(delta < 0n ? -delta : 0n) };
  });
  const sharedGap = debt > cap ? debt - cap : 0n;
  const deficit = sharedGap > localDebtGap ? sharedGap : localDebtGap;
  const room = deficit > 0n ? 0n : cap - debt < localRoom ? cap - debt : localRoom;
  return {
    flagged,
    accounts,
    advisoryOnly: true as const,
    positions: positions.length,
    separate: decimal(separate),
    together: decimal(combined),
    xlm: decimal(aggregate("xlm")),
    nominal: decimal(value),
    debt: decimal(debt),
    exit: decimal(exit),
    valuation: decimal(valuation),
    limit: decimal(cap),
    room: decimal(room),
    deficit: decimal(deficit),
    constraint: valuation < exit ? "VALUATION" : "EXIT",
    decision: deficit > 0n ? "HOLD" : loan > room ? "LIMIT" : "WITHIN_SCREEN",
    requested: decimal(loan),
    shockBps,
  };
}

export type PoolRequest = { account: string; requested: string };
export type PoolBook = Omit<PoolExposure, "requested">;
/** Ordered all-or-nothing requests against a single observation. A rejected
 * request consumes nothing. A smaller counteroffer must be submitted explicitly.
 * No state persists between calls. Inputs and outputs are advisory only. */
export function poolRequests(book: PoolBook, requests: readonly PoolRequest[]) {
  if (!Array.isArray(requests) || requests.length === 0 || requests.length > 100)
    throw Error("Expected 1–100 requests");
  const total = poolExposure({ ...book, requested: "0" });
  // Report amounts can exceed the input field width when positions are combined.
  const fixed = (s: string) => BigInt(s.replace(".", ""));
  const balances = new Map(
    total.accounts.map((p, i) => {
      const spare = fixed(p.limit) - units(book.positions[i].debt);
      return [p.account, spare > 0n ? spare : 0n] as const;
    }),
  );
  let shared = fixed(total.room);
  const results = Array.from(requests, ({ account, requested }) => {
    const local = balances.get(account);
    if (local === undefined) throw Error("Account outside the eligible sample");
    if (typeof requested !== "string" || !/^\d{1,12}(?:\.\d{1,7})?$/.test(requested))
      throw Error("Invalid request amount");
    const ask = units(requested),
      available = local < shared ? local : shared;
    const hold = total.decision === "HOLD";
    const decision = hold ? "HOLD" : ask > available ? "LIMIT" : "WITHIN_SCREEN";
    const constrainedBy = hold ? "DEFICIT" : local < shared ? "ACCOUNT" : local > shared ? "SHARED" : "BOTH";
    const proposed = ask < available ? ask : available;
    const consumed = decision === "WITHIN_SCREEN" ? ask : 0n;
    const before = shared;
    shared -= consumed;
    balances.set(account, local - consumed);
    return {
      account,
      requested: decimal(ask),
      decision,
      constrainedBy,
      accountRoom: decimal(local),
      sharedRoom: decimal(before),
      available: decimal(available),
      proposed: decimal(proposed),
      reduction: decimal(ask - proposed),
      sharedAfter: decimal(shared),
      accountAfter: decimal(local - consumed),
    };
  });
  return { advisoryOnly: true as const, results, sharedRemaining: decimal(shared) };
}
