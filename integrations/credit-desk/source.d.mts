export type Check = {
  state: "SAME_LEDGER" | "UNCHANGED_REREAD";
  pool:string;oracle:string;source:string;signedLedger:number;ledger:number;
  oracleLedgers:number[];signedOracleLedgers:number[];entries:number;positions:number;
  ratio:string;priceAt:number;quotes:"ISSUER_ONLY";
};
export function checkDirect(sdk:object,file:unknown):Promise<Check & {issuerSource:string;observed:unknown}>;
export function compareSources(sdk:object,file:unknown,evidence:unknown):Check;
