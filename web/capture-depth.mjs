import {writeFile} from "node:fs/promises";
import {depthScreen} from "./src/depth-scan.ts";
const screen=await depthScreen();
console.table(screen.rows.map(r=>({symbol:r.symbol,SDF:r.sdf?.routes.length,LOBSTR:r.lobstr?.routes.length})));
if(process.argv[2]) await writeFile(process.argv[2],JSON.stringify(screen,null,2)+"\n",{flag:"wx"});
