import { firstScreen } from "../../sdk/src/screen.ts";
import type { PoolBook } from "../../sdk/src/pool-exposure.ts";

// Recorded certify return, verified again by replayTicket in the CLI.
export const certified = 41868543n;
export const parityHash = "a814d5839e955d8a31449830637495e4f931ed3bcdaff4f13d367d46a452bbd2";
export function parseGrid(csv: string) {
  const [header,...rows]=csv.trimEnd().split("\n");
  if (header !== "shockBps,account,group,funded,ceiling" || rows.length !== 10001)
    throw Error("Incomplete WASM output");
  return rows.map((row, i) => {
    const fields=row.split(",");
    if(fields.length!==5 || fields[0]!==String(i) || fields.some(v=>!/^\d+$/.test(v)))
      throw Error("Missing or invalid shock at "+i);
    return fields.slice(1).map(v=>BigInt(v));
  });
}
export function compareRow(book:PoolBook,shock:number,recorded:bigint[]) {
  const z=firstScreen(book,shock,certified);
  const names=["account","group","funded","ceiling"] as const;
  for(const [i,key] of names.entries()) {
    if(z[key]!==recorded[i]) throw Error("Mismatch at "+shock+" bps in "+key);
  }
  return z;
}
export function compareGrid(book:PoolBook,csv:string) {
  const rows=parseGrid(csv);
  rows.forEach((row,i)=>compareRow(book,i,row));
  return rows.length;
}
