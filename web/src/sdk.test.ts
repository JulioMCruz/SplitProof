import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SplitProof } from "../../sdk/src/index.ts";
import sample from "../../sdk/examples/spy.json" with {type:"json"};
import webPin from "./report-key.json" with {type:"json"};
import sdkPin from "../../sdk/src/report-key.json" with {type:"json"};
import list from "./stocks.json" with {type:"json"};
import { catalog } from "./exit-model.ts";
import { STOCK_ISSUER } from "./issuers.ts";
import * as sdkIssuers from "../../sdk/src/issuers.ts";

test("publisher, standalone SDK and recordings agree on key, issuer, catalog and quote", async () => {
  assert.deepEqual(webPin, sdkPin);
  assert.deepEqual(list, catalog);
  assert.equal(STOCK_ISSUER, sdkIssuers.STOCK_ISSUER);
  const recording = JSON.parse(readFileSync(new URL("../public/pool-policy.json",import.meta.url),"utf8"));
  assert.deepEqual(sample, recording.rounds[1].report);
  assert.ok(await SplitProof.verify(sample,"SPY"));
});
