import assert from "node:assert/strict";
import {test} from "node:test";
import {emptyLog, events, restoreLog, updateLog, validThrough} from "./monitor.ts";
import {inspect, type Reading} from "./watch.ts";
import run from "./late-run.json" with {type:"json"};
import {replay} from "./late-check.ts";

const now = 1800000000;
const one = 10n ** 18n;
const source = {now:8n*one, next:8n*one, effectiveAt:now};
const before = {now:one, next:one, effectiveAt:0, checkedAt:now};
const alert = inspect("SNDK",source,before,now);
const recovered = inspect("SNDK",source,{...source,checkedAt:now},now);
const unknown = inspect("SNDK",undefined,before,now);

test("a fresh match closes one incident exactly once, even across reloads",()=>{
  const clear = updateLog(emptyLog(),[recovered],now);
  assert.deepEqual(clear,emptyLog());
  const first = updateLog(clear,[alert],now);
  assert.equal(first.open.length,1);
  const loaded = restoreLog(JSON.stringify(first));
  const next = updateLog(loaded,[alert],now+5000);
  assert.deepEqual(first,next);
  assert.deepEqual(updateLog(next,[],now+6000),first);
  const outage = updateLog(next,[unknown],now+7000);
  assert.equal(outage.open[0].level,"check");
  assert.equal(outage.open[0].first,now);
  const closed = updateLog(outage,[recovered],now+9000);
  assert.deepEqual(closed.open,[]);
  assert.deepEqual(closed.history.map(item=>item.level),["match","check","review"]);
  assert.equal(closed.history[0].observed - closed.history[0].first,9000);
  assert.deepEqual(updateLog(closed,[recovered],now+12000),closed);
});

test("per-asset state survives unrelated changes and the 200-entry limit",()=>{
  const qqq: Reading = {...alert,symbol:"QQQ"};
  let log = updateLog(emptyLog(),[qqq,alert],now);
  for (let i=1;i<220;i++) log = updateLog(log,[i%2 ? recovered : alert],now+i);
  assert.equal(log.history.length,200);
  assert.equal(log.open.length,1);
  assert.equal(log.open[0].symbol,"QQQ");
  assert.equal(log.open[0].first,now);
  const updated = updateLog(log,[{...qqq,registry:"2"}],now+400);
  assert.equal(updated.history[0].registry,"2");
  assert.equal(updated.history[0].first,now);
});

test("damaged session data and malformed times do not break monitoring",()=>{
  for(const raw of [null,"", "{", "null", '{"open":[],"history":[{}]}',
    JSON.stringify({open:[],history:[{...alert,first:now,observed:1e17}]})]){
    assert.deepEqual(restoreLog(raw),emptyLog());
  }
});

test("recorded SNDK trace distinguishes local observations from Stellar receipts",()=>{
  replay(run);
  assert.deepEqual(events.map(event=>event.offset),["+0s","+56.7s","+125s","+130s","+130.7s","+190s","+195s"]);
  assert.equal(events[1].at,run.samples[1].observed);
  assert.equal(events[4].at,run.samples[2].observed);
  for(const event of events) {
    if (event.kind==="Local observation") assert.equal(event.href,"./evidence.html#late-run");
    else assert.ok(run.steps.some(step=>step.time*1000===event.at && event.href.endsWith(step.hash)));
  }
});

test("screen snapshots expire on pause, a report deadline or a scheduled action",()=>{
  const at = now * 1000;
  assert.equal(validThrough([recovered],at),at+120000);
  const deadline = at + 28*60000;
  assert.equal(validThrough([recovered],deadline-1000),deadline);
  const pending = {...recovered, level:"upcoming" as const, sourceChange:{next:"16",effectiveAt:now+12}};
  assert.equal(validThrough([pending],at),at+12000);
});
