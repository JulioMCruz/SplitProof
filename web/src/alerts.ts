// Read-only, newline-delimited JSON for a pool operator's scheduler. Never signs.
import { setTimeout as sleep } from "node:timers/promises";
import { STOCKS } from "./stocks.ts";
import { exitStatus, live, POLL_SECONDS, replay } from "./watch.ts";

const args = process.argv.slice(2);
const tickers = args.filter(a => !a.startsWith("--")).map(a => a.toUpperCase());
if (args.includes("--replay") && args.length === 1) {
  for (const reported of [true, false]) {
    console.log(JSON.stringify({ mode: "simulation", reported, steps: ([0,120,180] as const).map(t => replay(reported, t)) }));
  }
} else if (args.some(a => a.startsWith("--") && a !== "--watch") ||
    tickers.some(t => !STOCKS.some(stock => stock.symbol === t))) {
  console.error("Usage: npm run --silent alerts -- [--watch] [SNDK QQQ ...] or --replay");
  process.exitCode = 2;
} else {
  const watch = args.includes("--watch");
  do {
    try {
      const readings = (await live()).filter(r => !tickers.length || tickers.includes(r.symbol));
      const status = exitStatus(readings);
      console.log(JSON.stringify({ mode: "live", at: new Date().toISOString(), status, readings }));
      process.exitCode = status;
    } catch {
      process.exitCode = 2;
      console.log(JSON.stringify({ mode: "live", at: new Date().toISOString(), status: 2, error: "Source unavailable or incomplete" }));
    }
    if (watch) await sleep(POLL_SECONDS * 1000);
  } while (watch);
}
