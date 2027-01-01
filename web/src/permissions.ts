import {Address, scValToNative, StrKey, xdr, hash} from "@stellar/stellar-sdk";
import {examples, replayPool, type Observation} from "./pool-reader.ts";
import {check} from "./late-check.ts";

type Row = {pool:string;hash:string;raw:string;admin:string;adminHash:string|null;adminLedger:number|null;adminXdr:string|null};
export type Snapshot = {network:string;ledger:number;pools:Row[];code:Record<string,string[]>};
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
export const checksum=(value:unknown)=>hex(hash(new TextEncoder().encode(JSON.stringify(value)) as Parameters<typeof hash>[0]));
export const matrixPin="fe7c97329caeb088baf58c4de31b12dd781fffa684f8cd2536a3671905b94d39";
function instance(raw:string,id:string,program:string){
  const data=xdr.LedgerEntryData.fromXDR(raw,"base64");
  if(data.type!=="contractData"||data.contractData.val.type!=="scvContractInstance")throw Error("No instance");
  const c=data.contractData;
  check(Address.fromScAddress(c.contract).toString()===id && c.key.type==="scvLedgerKeyContractInstance","instance address");
  const v=data.contractData.val.instance;
  check(v.executable.type==="contractExecutableWasm" && hex(v.executable.wasmHash.value)===program,"program digest");
  return Object.fromEntries((v.storage??[]).map(e=>[scValToNative(e.key),scValToNative(e.val)]));
}
export function matrix(s:Snapshot, observations:Observation[]){
  check(checksum(s)===matrixPin && s.network==="public" && s.pools.length===examples.length && observations.length===examples.length,"pinned public ledger");
  return s.pools.map((row,index)=>{
    const {pool,hash,admin,raw,adminHash,adminXdr,adminLedger}=row;
    const saved=replayPool(observations[index]);
    const info=instance(raw,pool,hash);
    check(pool===examples[index].id && pool===saved.pool && hash===saved.family.hash &&
      saved.admin===admin && info.Admin===admin && info.Name===saved.name &&
      info.Backstop===saved.family.backstop && Number.isInteger(info.Config.status),"registration and authority");
    const routes=["submit","submit_with_allowance","flash_loan","update_status","propose_admin","accept_admin"];
    check(routes.every(f=>s.code[hash].includes(f)),"pool methods");
    const functions=adminHash?s.code[adminHash]:[];
    if(StrKey.isValidContract(admin)){
      if(!adminHash||!adminXdr||adminLedger!==s.ledger)throw Error("Administrator evidence missing or stale");
      instance(adminXdr,admin,adminHash);
    }else check(StrKey.isValidEd25519PublicKey(admin)&&!adminHash&&!adminXdr,"account admin");
    const kind=!adminHash?"Account":functions.includes("propose")&&functions.includes("execute")&&functions.includes("vote")
      ?"Governance":functions.includes("set_status")&&!functions.includes("propose_admin")?"Status controller":"Other contract";
    const consent=kind==="Account"?"Account signers must authorize nomination. Thresholds untested.":
      kind==="Governance"?"A governance proposal and execution would need review. No vote or approval observed.":
      kind==="Status controller"?"No nomination method in the controller interface. Ownership transfer alone would keep this controller in place.":
      "No supported delegation path established.";
    return {pool,admin,adminHash,hash,kind,consent,functions,routes,label:examples[index].label,
      status:Number(info.Config.status),ledger:s.ledger,permission:"Read only",delegated:false as const};
  });
}
