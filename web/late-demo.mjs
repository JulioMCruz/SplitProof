// One throwaway account. Only Stellar testnet, no personal keys or wallet.
import { readFile, writeFile } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { Address, Asset, Operation, Networks, SorobanDataBuilder, TransactionBuilder, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import deployment from '../deployments/testnet.json' with { type: 'json' };
import { newVisitor, send, create, transact, server, patiently, read, UNIT } from './src/stage.ts';
import { inspect, POLL_SECONDS } from './src/watch.ts';

const early = process.argv.includes('--early');
const missing = early || process.argv.includes('--missing');
const folder = missing ? 'missing' : 'late';
const wasm = await readFile('../target/' + folder + '/wasm32v1-none/release/demo_stage.wasm');
const digest = createHash('sha256').update(wasm).digest('hex');
assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET);
const actor = await newVisitor();
const address = a => new Address(a).toScVal();
const who = address(actor.address);
const run = { network: 'testnet', account: actor.address, digest, steps: [],
  ...(missing ? { countLimit: 60 } : { pollSeconds: POLL_SECONDS, reportTarget: 120, reviewTarget: 60, samples: [] }) };
const file = '../target/' + folder + '/' + actor.address + '.json';
console.log(file);
async function step(label, submit) {
  const started = Date.now();
  const {hash, value} = await patiently(submit);
  const confirmed = Date.now();
  const tx = await patiently(async () => {
    const t = await server.getTransaction(hash);
    assert.equal(t.status, 'SUCCESS');
    return t;
  });
  const preimage = new xdr.InvokeHostFunctionSuccessPreImage({
    returnValue: tx.returnValue, events: tx.events.contractEventsXdr.flat()
  }).toXDR('base64');
  const entry = {label, hash, ledger: tx.ledger, time: Number(tx.createdAt), started, confirmed, preimage};
  run.steps.push(entry);
  console.log(label, entry.time, entry.ledger, hash, value?.scene ?
    [value.oracle_status, value.guarded.price, value.guarded.debt] : value);
  await writeFile(file, JSON.stringify(run, null, 2) + '\n');
  return value;
}

await step('upload', () => transact(actor, 'upload', Operation.uploadContractWasm({wasm}), false));
if (early) {
  const oracle = await readFile('../target/wasm32v1-none/release/splitproof_oracle.wasm');
  run.oracleDigest = createHash('sha256').update(oracle).digest('hex');
  await step('oracle_upload', () => transact(actor, 'upload', Operation.uploadContractWasm({wasm:oracle}), false));
}
// New code can be expensive to keep alive for the oracle's 90-day lifetime.
// Extend testnet code in bounded increments before opening the two pools.
if (early) {
  run.storage = [];
  for (const [id, target] of [[run.oracleDigest,1560000],[digest,520000]]) {
    const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({hash:Buffer.from(id,'hex')}));
    for (const extendTo of Array.from({length:Math.ceil(target/260000)},(_,i)=>(i+1)*260000)) {
      const {entries,latestLedger}=await server.getLedgerEntries(key);
      assert.equal(entries.length,1);
      if (entries[0].liveUntilLedgerSeq-latestLedger >= extendTo-100) continue;
      const draft=new TransactionBuilder(await server.getAccount(actor.address),{
        networkPassphrase:Networks.TESTNET,fee:"1000000",
        sorobanData:new SorobanDataBuilder().setReadOnly([key]).build()
      }).addOperation(Operation.extendFootprintTtl({extendTo})).setTimeout(180).build();
      const tx=await server.prepareTransaction(draft);
      assert(Number(tx.fee)<=200000000 && tx.operations.length===1 &&
        tx.operations[0].type==="extendFootprintTtl", "storage fee or operation outside limits");
      const sent=await server.sendTransaction(await actor.sign(tx));
      const confirmed=await server.pollTransaction(sent.hash,{attempts:25});
      assert.equal(confirmed.status,"SUCCESS");
      console.log("storage",extendTo,sent.hash);
      run.storage.push({id,extendTo,hash:sent.hash});
    }
  }
}
const asset = new Asset(missing ? 'DRILL' : 'SNDK', actor.address);
const stock = asset.contractId(Networks.TESTNET);
await step('stock', () => transact(actor, 'stock', Operation.createStellarAssetContract({asset}), false));
const h = deployment.wasm;
const code = key => Buffer.from(h[key], 'hex');
const parts = xdr.ScVal.scvMap(Object.entries({
  backstop: address(deployment.backstop), dollar: code('share_token'), feed: code('demo_feed'),
  ibm: address(stock), multiply: code('demo_multiply'), oracle: early ? Buffer.from(run.oracleDigest,'hex') : code('splitproof_oracle'),
  pool: code('blend_pool_v2'), registry: code('share_registry'), sndk: address(stock),
}).map(([key, value]) => new xdr.ScMapEntry({
  key: xdr.ScVal.scvSymbol(key), val: nativeToScVal(value)
})));
const salt = randomBytes(32);
const stage = await step('stage', () => create(actor, digest, [parts], salt));
await step('admin', () => send(actor, stock, 'set_admin', [address(stage)]));
const call = (label, method = label, args = [], auth = true) =>
  step(label, () => send(actor, stage, method, [who, ...args], auth));
const ask = label => call(label, 'borrow', [nativeToScVal(BigInt(100 * UNIT), {type:'i128'})]);
const until = async time => sleep(Math.max(0, time - Date.now()));
async function sample() {
  const started = Date.now();
  const [source, at, registry, ledger] = await patiently(() => read(stage, 'late_watch', [who]));
  const observed = Date.now();
  const reading = inspect('SNDK', {now:source, next:source, effectiveAt:Number(at)},
    {now:registry, next:registry, effectiveAt:0, checkedAt:Number(ledger)}, Math.floor(observed / 1000));
  const point = {started, observed, ledgerTime:Number(ledger), effectiveAt:Number(at),
    source:reading.source, registry:reading.registry, level:reading.level};
  run.samples.push(point);
  console.log('watch', point);
  return point;
}
await call('open','open',[nativeToScVal(0, {type:'u32'})]);
if (early) {
  const due = Number(await call('arm_schedule'));
  const start = run.steps.find(s => s.label === 'open').time;
  assert.equal(due, start + 35);
  await call('reverse_price');
  await until((due + 1) * 1000);
  const [checked,view] = await call('overdue','count_age',[],false);
  assert.equal(Number(checked), start);
  assert.equal(view.oracle_status, 13);
  const outcome = await call('blocked','borrow',[nativeToScVal(20_000n * BigInt(UNIT),{type:'i128'})]);
  assert.equal(outcome.careful,0);
  assert.equal(outcome.guarded,1);
  assert(run.steps.at(-1).time < start + 60, 'Repeat to demonstrate the early refusal before hard expiry.');
  await call('pay_back');
} else if (missing) {
  const bigAsk = label => call(label, 'borrow', [nativeToScVal(20_000n * BigInt(UNIT), {type:'i128'})]);
  const age = label => call(label, 'count_age', [], false);
  const [checked] = await age('fresh');
  await bigAsk('before');
  await call('reverse_price');
  await until((Number(checked) + run.countLimit + 1) * 1000);
  await age('expired');
  await bigAsk('blocked');
  await age('debts');
  await call('pay_back');
  // A new scene on the same stage, with fresh inputs and the crash price path.
  await call('crash_open','open',[nativeToScVal(2, {type:'u32'})]);
  await call('change_one');
  await age('crash_price');
  await call('strike');
  await age('auction');
} else {
  await call('baseline','look',[],false);
  const first = await sample();
  const changed = await call('late_price');
  await ask('exposed');
  await until(first.started + POLL_SECONDS * 1000);
  await sample();
  await call('still_late','look',[],false);
  await until((Number(changed.now) + run.reportTarget) * 1000);
  const paused = await call('late_report');
  await ask('paused');
  await sample();
  await until((Number(paused.now) + run.reviewTarget) * 1000);
  await call('late_review');
  await ask('resumed');
  await call('final','look',[],false);
}
console.log('Recorded', file);
