import {test} from "node:test";
import assert from "node:assert/strict";
import {BLEND_POOL} from "./mainnet.ts";
import snapshot from "../public/stellar-reserves.json" with {type:"json"};
import stocks from "./stocks.json" with {type:"json"};

test("a token can authorize the pool while remaining unlisted and unquoted",()=>{
  const {pool,ledger,oracleLedger,qqq,allowed,reserves,prices}=snapshot;
  assert.equal(pool,BLEND_POOL);
  assert.equal(ledger,66277747);
  assert.equal(oracleLedger,ledger);
  assert.deepEqual(allowed,{ledger,value:true});
  assert.equal(qqq,stocks.find(s=>s.symbol==="QQQ")!.stellar);
  assert(!reserves.includes(qqq));
  assert.deepEqual(prices.filter(p=>p.listed).map(p=>p.id),reserves);
  assert.deepEqual(prices.filter(p=>p.listed).map(p=>p.symbol),["XLM","USDC","EURC"]);
  assert(prices.every(p=>p.ledger===ledger));
  assert(prices.filter(p=>p.listed).every(p=>p.price&&BigInt(p.price.price)>0n&&p.error===null));
  assert.deepEqual(prices.find(p=>p.id===qqq),{id:qqq,symbol:"QQQ",ledger,listed:false,price:null,error:104});
});
