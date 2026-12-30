import { test } from "node:test";
import assert from "node:assert/strict";
import sample from "./qqq-sample.json" with { type: "json" };
import { compareRequest, quote, type Observation } from "./pool-quote.ts";

const shares = 1001904344008846442n;
const tick = sample.observed;
const data: Observation = {
  symbol:"QQQ", observed:tick, origin:{now:shares,next:shares,effectiveAt:0},
  copy:{now:shares,next:shares,effectiveAt:0,checkedAt:sample.reading.checkedAt},
  price:BigInt(sample.priceUnits),priceAt:sample.priceAt
};
const calc = (d:Partial<Observation>={}, at=tick) => quote({...data,...d},sample.inputs,at);

test("QQQ snapshot can be reproduced in integer cents, including debt", () => {
  assert.deepEqual(calc(),sample);
  assert.equal(calc().availableCents,"368412");
  assert.equal(quote(data,{...sample.inputs,debt:"4684.13"},tick).availableCents,"0");
  assert.equal(quote(data,{...sample.inputs,tokens:"0.0000001",debt:"0"},tick).limitCents,"0");
});

test("reject future, expired or missing readings and respect each expiry", () => {
  assert.equal(calc({},tick+59).state,"estimate");
  assert.equal(calc({},tick+60).state,"hold");
  for (const partial of [
    {price:null}, {price:0n}, {price:-1n}, {priceAt:tick+30}, {priceAt:tick-86400},
    {observed:tick+1}, {copy:{...data.copy,checkedAt:tick-21600}},
    {copy:{...data.copy,checkedAt:tick+30}}
  ]) assert.equal(calc(partial).availableCents,null);
  assert.equal(calc({priceAt:tick-86399}).expiresAt,tick+1);
});

test("one atomic share unit of difference or a scheduled split suppresses estimates", () => {
  assert.equal(calc({origin:{...data.origin,now:shares+1n,next:shares+1n}}).state,"hold");
  const change = {...data.origin,next:2n*shares,effectiveAt:tick+180};
  assert.equal(calc({origin:change,copy:{...data.copy,...change}}).state,"hold");
  assert.throws(()=>calc({symbol:"UNKNOWN"}),/Unknown asset/);
});

test("reject blank, fractional overprecision, negative, infinite and out-of-range input", () => {
  for (const patch of [{debt:"-10"},{debt:"3.001"},{tokens:""},{tokens:"1e10"},{tokens:"0"},
    {tokens:"0.00000001"},{ltv:"100.01"},{ltv:"NaN"},{ltv:"0"},{ltv:"Infinity"}]) {
    const result = quote(data,{...sample.inputs,...patch},tick);
    assert.equal(result.state,"hold");
    assert.equal(result.limitCents,null);
  }
});

test("the request comparison uses exact cents and never overrides a hold",()=>{
  assert.deepEqual(compareRequest(calc(),"3684.12"),{state:"within",requestedCents:"368412",differenceCents:"0"});
  assert.equal(compareRequest(calc(),"3684.13").state,"above");
  assert.equal(compareRequest(calc(),"3000").differenceCents,"68412");
  for(const bad of ["0","1e5","0.333","-1",""])assert.equal(compareRequest(calc(),bad).state,"invalid");
  assert.deepEqual(compareRequest(calc({price:null}),"1"),{state:"hold",requestedCents:"100",differenceCents:null});
});
test("stricter price policies expire the quote without extending any other deadline",()=>{
  assert.equal(quote(data,sample.inputs,tick,300).state,"hold");
  assert.equal(quote(data,sample.inputs,tick,1800).state,"estimate");
  assert.equal(quote(data,sample.inputs,tick,9999999).state,"hold");
  const fresh={...data,priceAt:tick-299};
  assert.equal(quote(fresh,sample.inputs,tick,300).expiresAt,tick+1);
  assert.equal(quote(fresh,sample.inputs,tick+1,300).state,"hold");
});
