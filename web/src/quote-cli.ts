import { defaultInputs, observe, quote } from "./pool-quote.ts";

const [symbol="QQQ", tokens=defaultInputs.tokens, ltv=defaultInputs.ltv, debt=defaultInputs.debt] = process.argv.slice(2);
try {
  const q = quote(await observe(symbol.toUpperCase()), { tokens, ltv, debt });
  console.log(JSON.stringify(q,null,2));
  if (q.state !== "estimate") process.exitCode = 1;
} catch {
  console.log(JSON.stringify({symbol,network:"testnet",state:"hold",availableCents:null,reason:"Unknown asset or incomplete read."}));
  process.exitCode = 2;
}
