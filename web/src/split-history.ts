// Every split that Yahoo Finance knows of for the 47 stocks on Stellar, and how far each stock really
// moved that night: `npm run split-history`. It needs no key. It compares them with the list that
// `contracts/oracle/tests/real_splits.rs` takes through the contract, and `--write` makes that list.

import { readFile, writeFile } from "node:fs/promises";
import stocks from "./stocks.json" with { type: "json" };

const FILE = new URL("../../contracts/oracle/tests/data/splits.txt", import.meta.url);
const HEADER = `# Splits of the 47 stocks on Stellar, from Yahoo Finance, on days when they traded.
# Day, stock, new shares, old shares, and the move from the last close to the open in 0.01%.
# Yahoo Finance also counts stock dividends, and the spin-off of IBM in 2021.
# Two of QUBT are left out, from 2007 and 2018: nobody traded it on those days.
`;

type Chart = {
  meta: { gmtoffset: number };
  timestamp: number[];
  events?: { splits?: Record<string, { date: number; numerator: number; denominator: number }> };
  indicators: {
    quote: [{ open: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }];
  };
};

/** The splits of a stock, one line each. Yahoo counts today's shares in every price, so the move is
    the one of the stock itself. */
async function splits(symbol: string): Promise<string[]> {
  const until = Math.floor(Date.now() / 1000);
  const response = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?period1=0&period2=${until}&interval=1d&events=split`,
    { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20_000) },
  );
  if (!response.ok) throw new Error(`Yahoo Finance answers ${response.status} for ${symbol}`);
  const { chart } = (await response.json()) as { chart: { result: [Chart] } };
  const { meta, timestamp, events, indicators } = chart.result[0];
  const [{ open, close, volume }] = indicators.quote;
  const day = (time: number) =>
    new Date((time + meta.gmtoffset) * 1000).toISOString().slice(0, 10);
  return Object.values(events?.splits ?? {}).flatMap(({ date, numerator, denominator }) => {
    const at = timestamp.findIndex((time) => day(time) >= day(date));
    const [before, after] = [close[at - 1], open[at]];
    if (!before || !after || !volume[at]) return [];
    const move = Math.round((after / before - 1) * 10_000);
    return `${day(timestamp[at])} ${symbol} ${numerator} ${denominator} ${move}`;
  });
}

const found: string[] = [];
for (let i = 0; i < stocks.length; i += 6) {
  const some = await Promise.all(stocks.slice(i, i + 6).map(({ symbol }) => splits(symbol)));
  found.push(...some.flat());
}
found.sort();
if (process.argv.includes("--write")) await writeFile(FILE, `${HEADER}${found.join("\n")}\n`);

const listed = (await readFile(FILE, "utf8")).split("\n").filter((line) => /^\d/.test(line));
const missing = found.filter((line) => !listed.includes(line));
const gone = listed.filter((line) => !found.includes(line));
for (const line of missing) console.log(`Not in the list: ${line}`);
for (const line of gone) console.log(`Yahoo Finance no longer says: ${line}`);
console.log(`${found.length} splits of the ${stocks.length} stocks on Stellar, ${listed.length} in the list.`);
if (missing.length + gone.length > 0) process.exitCode = 1;
