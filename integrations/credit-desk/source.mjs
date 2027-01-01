// Read-only, independent of the proposal endpoint and of the dashboard decoder.
// Call after verifyAdvisory (consumer) or verifyProposal (interactive preview).
const pool = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO";
const factory = "CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL";
const program = "a41fc53d6753b6c04eb15b021c55052366a4c8e0e21bc72700f461264ec1350e";
const backstop = "CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ";
const oracle = "CCVTVW2CVA7JLH4ROQGP3CU4T3EXVCK66AZGSM4MUQPXAI4QHCZPOATS";
const cash = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const endpoints = ["https://mainnet.sorobanrpc.com","https://soroban-rpc.mainnet.stellar.gateway.fm"];
const now=()=>Math.floor(Date.now()/1000);
const requireMatch=(ok,message)=>{if(!ok)throw Error(message)};
const decimal=n=>String(n/10000000n)+"."+String(n%10000000n).padStart(7,"0");
const b64=x=>x.toXDR("base64");
const hex=v=>Array.from(v,c=>c.toString(16).padStart(2,"0")).join("");

function plan(S,accounts) {
  const {Asset,Networks,Address,xdr}=S;
  const assets=[Asset.native().contractId(Networks.PUBLIC),new Asset("USDC",cash).contractId(Networks.PUBLIC)];
  const tag=(name,asset)=>xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name),new Address(asset).toScVal()]);
  const key=(id,name,asset)=>xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract:new Address(id).toScAddress(),durability:xdr.ContractDataDurability.persistent,
    key:asset?tag(name,asset):name?xdr.ScVal.scvSymbol(name):xdr.ScVal.scvLedgerKeyContractInstance(),
  }));
  const keys=[key(pool),key(pool,"ResList"),key(factory,"Contracts",pool),
    ...assets.flatMap(asset=>[key(pool,"ResConfig",asset),key(pool,"ResData",asset)]),
    ...accounts.map(a=>key(pool,"Positions",a))];
  return {assets,keys,tag};
}

async function read(S,source,accounts) {
  const {Account,Contract,Networks,TransactionBuilder,rpc}=S;
  const server=new rpc.Server(source,{timeout:6500});
  const {keys,assets,tag}=plan(S,accounts);
  const prices=assets.map(async asset=>{
    const account=new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF","0");
    const tx=new TransactionBuilder(account,{fee:"100",networkPassphrase:Networks.PUBLIC})
      .addOperation(new Contract(oracle).call("lastprice",tag("Stellar",asset))).setTimeout(30).build();
    const r=await server.simulateTransaction(tx);
    requireMatch(rpc.Api.isSimulationSuccess(r)&&r.result,"Oracle unavailable");
    return {asset,oracle,ledger:r.latestLedger,raw:b64(r.result.retval)};
  });
  const [network,data,feed]=await Promise.all([server.getNetwork(),server.getLedgerEntries(...keys),Promise.all(prices)]);
  return {source,network:network.passphrase,ledger:data.latestLedger,feed,
    entries:data.entries.map(e=>({key:b64(e.key),raw:b64(e.val),last:e.lastModifiedLedgerSeq}))};
}

// Exported separately for deterministic recorded-data tests. Never substitutes
// a supplied observation for a network read in the live entry point.
export function compareSources(S,file,direct) {
  const {xdr,Networks,scValToNative}=S;
  const {proposal:p,snapshot:s}=file;
  const {accounts}=p.intent;
  requireMatch(endpoints.includes(s.source)&&endpoints.includes(direct.source)&&p.intent.pool===pool&&s.pool===pool&&s.ledger===p.ledger&&direct.network===Networks.PUBLIC,"Wrong pool or network");
  const {keys,assets}=plan(S,accounts);
  requireMatch(Number.isSafeInteger(direct.ledger)&&direct.ledger>=p.ledger,"Inconclusive · behind signed ledger");
  const same=direct.ledger===p.ledger;
  const entries=keys.map(k=>{
    const id=b64(k);
    const get=xs=>xs.filter(x=>x.key===id);
    const a=get(s.entries),b=get(direct.entries);
    requireMatch(a.length===1&&b.length===1,"Inconclusive · missing or duplicate pool entry");
    if(a[0].raw!==b[0].raw||a[0].last!==b[0].last)
      throw Error(same?"Pool mismatch at signed ledger":"Inconclusive · pool changed, request a fresh order");
    requireMatch(Number.isSafeInteger(b[0].last)&&b[0].last>0&&b[0].last<=p.ledger,"Invalid modification ledger");
    const entry=xdr.LedgerEntryData.fromXDR(b[0].raw,"base64").contractData;
    requireMatch(b64(entry.contract)===b64(k.contractData.contract)&&b64(entry.key)===b64(k.contractData.key)&&
      entry.durability===k.contractData.durability,"Ledger key mismatch");
    return entry.val;
  });
  const instance=entries[0].instance;
  const info=Object.fromEntries(instance.storage.map(x=>[scValToNative(x.key),scValToNative(x.val)]));
  requireMatch(hex(instance.executable.wasmHash.value)===program && info.Backstop===backstop &&
    info.Config.oracle===oracle && [0,1].includes(info.Config.status) && scValToNative(entries[2])===true,
    "Pool code, status, factory or oracle mismatch");
  const reserves=scValToNative(entries[1]);
  const [a,x,b,u]=entries.slice(3,7).map(v=>scValToNative(v));
  requireMatch([a,b].every((r,i)=>r.enabled===true&&r.decimals===7&&reserves[r.index]===assets[i])&&
    a.c_factor===p.book.collateralFactor&&b.l_factor===p.book.liabilityFactor&&x.b_rate>0n&&u.d_rate>0n,
    "Reserve mismatch");
  const scale=1000000000000n;
  requireMatch(accounts.length===p.book.positions.length,"Incomplete borrower cohort");
  accounts.forEach((id,i)=>{
    const pos=scValToNative(entries[i+7]),row=p.book.positions[i];
    requireMatch(row.account===id&&Object.keys(pos.collateral).join()===String(a.index)&&
      Object.keys(pos.liabilities).join()===String(b.index)&&
      row.xlm===decimal(BigInt(pos.collateral[a.index])*BigInt(x.b_rate)/scale)&&
      row.debt===decimal((BigInt(pos.liabilities[b.index])*BigInt(u.d_rate)+scale-1n)/scale),
      "Collateral or debt mismatch");
  });
  const prices=assets.map(asset=>{
    const [saved,...other]=s.feed.filter(v=>v.asset===asset);
    const [fresh,...extra]=direct.feed.filter(v=>v.asset===asset);
    requireMatch(saved&&fresh&&!other.length&&!extra.length&&saved.oracle===oracle&&fresh.oracle===oracle&&
      Number.isSafeInteger(saved.ledger)&&Number.isSafeInteger(fresh.ledger)&&
      Math.abs(saved.ledger-p.ledger)<=3&&Math.abs(fresh.ledger-direct.ledger)<=3&&fresh.ledger>=saved.ledger,
      "Inconclusive · oracle ledger or identity");
    if(saved.raw!==fresh.raw)throw Error(saved.ledger===fresh.ledger?"Oracle mismatch at same ledger":"Inconclusive · oracle changed, request a fresh order");
    const value=scValToNative(xdr.ScVal.fromXDR(fresh.raw,"base64"));
    requireMatch(value.price>0n&&value.timestamp>0n,"Invalid oracle value");
    return value;
  });
  const times=prices.map(v=>Number(v.timestamp));
  requireMatch(times.every(n=>n<=p.observedAt+5&&p.observedAt-n<900)&&Math.min(...times)===p.priceAt&&
    p.book.usdcPrice==="1"&&decimal(prices[0].price*10000000n/prices[1].price)===p.book.xlmPrice,"Oracle valuation mismatch");
  const exact=same&&direct.feed.every(v=>v.ledger===p.ledger)&&s.feed.every(v=>v.ledger===p.ledger);
  return {state:exact?"SAME_LEDGER":"UNCHANGED_REREAD",pool,oracle,source:direct.source,
    signedLedger:p.ledger,ledger:direct.ledger,oracleLedgers:direct.feed.map(v=>v.ledger),
    signedOracleLedgers:s.feed.map(v=>v.ledger),entries:keys.length,positions:accounts.length,
    ratio:p.book.xlmPrice,priceAt:p.priceAt,quotes:"ISSUER_ONLY"};
}

export async function checkDirect(S,file) {
  const p=file.proposal;
  requireMatch(p.intent.mode==="live"&&p.intent.pool===pool&&p.expiresAt>now(),"Live Fixed v2.1 order required");
  let result;
  // A different public provider gets the first request. Endpoint selection
  // remains local. Never fetch a URL supplied by a receipt.
  const preferred=endpoints.filter(v=>v!==file.snapshot.source);
  for(const source of [...new Set([...preferred,...endpoints])]){
    try {result=await read(S,source,p.intent.accounts);break}
    catch(error) {
      if (error instanceof ReferenceError || error instanceof SyntaxError) throw error;
      // A failed read may use a fallback provider. Never retry a disagreement.
    }
  }
  requireMatch(result,"Inconclusive · Stellar RPC unavailable");
  const report=compareSources(S,file,result);
  requireMatch(p.expiresAt>now()&&now()-report.priceAt<900,"Expired during read");
  return {...report,issuerSource:file.snapshot.source,observed:result};
}
