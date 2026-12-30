export type Market = {
  marketId: string;
  collateralAsset: { address: string } | null;
  state: { borrowAssetsUsd: number | null } | null;
};

export type Asset = { symbol: string; origin: string; stellar: string };
export type Exposure = Asset & {
  loans: { marketId: string; usd: number }[];
  multiplier: string;
  priced: boolean;
  contractBalances: number;
  tokensInContracts: string;
};

export function loansByAsset(rows: Market[], assets: Asset[]) {
  const symbols = new Map(assets.map(a => [a.origin.toLowerCase(), a.symbol]));
  const bySymbol = new Map<string, Exposure["loans"]>();
  const seen = new Set<string>();
  for (const row of rows) {
    const symbol = symbols.get(row.collateralAsset?.address.toLowerCase() ?? "");
    if (!symbol) continue;
    const usd = row.state?.borrowAssetsUsd;
    if (usd == null || !Number.isFinite(usd) || usd < 0) throw new Error("Missing debt value for " + symbol);
    if (usd < 1) continue;
    if (!/^0x[0-9a-f]{64}$/i.test(row.marketId) || seen.has(row.marketId)) throw new Error("Invalid or duplicate market");
    seen.add(row.marketId);
    const loans = bySymbol.get(symbol) ?? [];
    loans.push({ marketId: row.marketId, usd });
    bySymbol.set(symbol, loans);
  }
  return bySymbol;
}

export const debt = (row: Exposure) => row.loans.reduce((sum, loan) => sum + loan.usd, 0);
export const adjusted = (row: Exposure) => BigInt(row.multiplier) !== 10n ** 18n;
export function demand(rows: Exposure[]) {
  const sum = (assets: Exposure[]) => assets.reduce((sum, row) => sum + debt(row), 0);
  return {
    assets: rows.length,
    markets: rows.reduce((n, row) => n + row.loans.length, 0),
    total: sum(rows),
    adjusted: sum(rows.filter(adjusted)),
    adjustedAssets: rows.filter(adjusted).length,
    priced: sum(rows.filter(row => row.priced)),
    held: rows.filter(row => row.contractBalances > 0).length,
  };
}
export const usd = (value: number) => "$" + Math.round(value).toLocaleString("en-US");
