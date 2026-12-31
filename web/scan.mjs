import {writeFile} from "node:fs/promises";
import {scan,study} from "./src/scan.ts";
import {catalog,validStudy,validCoverage} from "./src/exit-model.ts";
import assert from "node:assert/strict";
const coverage=await scan();
assert(validCoverage(coverage));
const exits=[];
for(const symbol of ["SPY","QQQ","NVDA"]){
 const s=await study(catalog.find(x=>x.symbol===symbol));
 assert(validStudy(s,symbol));
 exits.push(s);
 console.log(symbol,s.ref?.bid,s.reason,s.sales.map(a=>[a.usd,a.units,a.out,a.state]));
}
console.log("Coverage",coverage.rows.length,"matched",coverage.rows.filter(s=>s.level==="match").length,
"token bids",coverage.rows.filter(s=>s.ref).length,"oracle 104",coverage.rows.filter(s=>s.feeds[0]?.state==="104").length);
if(process.argv.includes("--snapshot"))await writeFile("public/desk-snapshot.json",JSON.stringify({coverage,exits},null,2)+"\n");
