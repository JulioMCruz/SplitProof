// Standalone consumer. Its only dependency is the installed SDK.
import { SplitProof } from "@splitproof/sdk";
import sample from "@splitproof/sdk/sample" with { type: "json" };

const live = process.argv.includes("--live");
const request = { asset: "SPY", collateralUSD: 50, requestedLoan: 35 };
const first = live ? await SplitProof.evaluate(request) : await SplitProof.replay(request, sample);
const rows = [first];
if (first.report) {
  for (const [requestedLoan, existingDebt] of [[4, 0], [1, 4]]) {
    const input = { ...request, requestedLoan, existingDebt };
    rows.push(live ? await SplitProof.evaluate(input, first.report) : await SplitProof.replay(input, first.report));
  }
}
console.table(rows.map(({ mode, verified, requestedLoan, existingDebt, quotedUSDC, availableCredit, decision, reason }) =>
  ({ mode, verified, requestedLoan, existingDebt, quotedUSDC, availableCredit, decision, reason })));
if (live) {
  const screen = await SplitProof.coverage();
  const item = screen.rows.find(row => row.symbol === request.asset);
  console.table(screen.pools.map(pool => ({
    pool: pool.id, ledger: pool.ledger, listed: pool.reserves.includes(item.id),
    oracle: item.feeds.find(feed => feed.id === pool.oracle)?.state ?? "unavailable"
  })));
}
if (!first.verified) process.exitCode = 1;
