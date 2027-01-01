# @splitproof/sdk

## Read-only decisions · 0.11.0

The named exports `signAdvisory` and `verifyAdvisory` bind a signed proposal to a desk’s liquidity assumption and a separate reviewer key. Use an independently retained order and public key. The consumer owns deduplication. `depthTest` holds price constant. `firstScreen(book, shockBps, certified)` returns four bigint amounts in 10⁻⁷ units for a combined price and exit shock on the first account of a three-position book. The caller authenticates that book and certified bid separately. Neither method submits a transaction. [Working integration and limitations](https://github.com/JulioMCruz/SplitProof/blob/main/docs/ADVISORY.md).

## Funded testnet orders

[Install a standalone credit desk](https://github.com/JulioMCruz/SplitProof/tree/main/integrations/credit-desk). The optional Node subpath `@splitproof/sdk/stellar-testnet` requires `@stellar/stellar-sdk@17.5.0`. Inspection of an archive cannot authorize payment. Version 0.11.0 submits only to the testnet build that recomputes the ceiling in Soroban. Its three-account input is pinned to historical Blend data. The mainnet reader remains advisory. Keep the trusted order, curator key and checkpoint outside the incoming payload.

## Signed credit proposals · 0.11.0

[API reference](../docs/PROPOSALS.md) · [OpenAPI](https://splitproof.cc/proposals.openapi.json) · [Node consumer](examples/proposal.mjs)

```js
import { SplitProof } from "@splitproof/sdk";
const intent = SplitProof.exampleIntent(); // Fixed v2.1, borrower A, 10 USDC
const {file, state} = await SplitProof.fetchProposal(intent);
const checked = await SplitProof.verifyProposal(file, intent);
console.log(state, checked.file.proposal.result.request.proposed); // EXAMPLE 8.8885411
```

Use your original intent, including the ordered account list and a fresh random 16-byte hex reference for a live request. Reject anything other than CURRENT for current information. Check validity again before use. The signature attests to SplitProof's calculation, never pool approval. The optional review receipt binds the signed proposal to the reviewer’s own Ed25519 key. See the guide for the trust boundary and example.

## Account requests

[Try the same request with two accounts](https://splitproof.cc/pools.html) · [Data, costs and permissions](../docs/REQUESTS.md). Use `poolRequests` to allocate credit. Use `poolExposure` for an unallocated group screen.

```js
import { SplitProof } from "@splitproof/sdk";
const book = {
  positions: [
    { account: "A", xlm: "100", debt: "65", quote: "100" },
    { account: "B", xlm: "100", debt: "10", quote: "100" }
  ],
  together: "200", xlmPrice: "1", usdcPrice: "1",
  collateralFactor: 9000000, liabilityFactor: 9000000,
  shockBps: 0
};
const batch = SplitProof.poolRequests(book, [
  { account: "A", requested: "10" },
  { account: "B", requested: "10" }
]);
console.log(batch.results.map(r => [r.decision, r.proposed]));
// LIMIT 5.0000000, WITHIN_SCREEN 10.0000000
```

Each request checks both the account's remaining limit and shared capacity. Process up to 100 requests in order on a single observed book. Only full passes consume capacity in this simulation. An excessive request returns a smaller counteroffer, with no automatic acceptance. An existing shortfall freezes the sample. Calls have no shared state. Pass the full queue together. The example is illustrative, with no network or wallet. No result reserves any funds.

## Existing pool risk

[Check a public pool](https://splitproof.cc/pools.html) or [read the implementation](../docs/POOLS.md). The web adapter handles Stellar XDR and queries. The SDK calculation is offline, dependency-free and advisory.

```js
import { SplitProof } from "@splitproof/sdk";
const result = SplitProof.poolExposure({
  positions: [
    { account: "A", xlm: "100", debt: "65", quote: "100" },
    { account: "B", xlm: "100", debt: "10", quote: "100" }
  ],
  together: "200", xlmPrice: "1", usdcPrice: "1",
  collateralFactor: 9000000, liabilityFactor: 9000000,
  shockBps: 1000, requested: "0"
});
console.log(result.limit, result.deficit, result.decision);
// 126.0000000 2.0000000 HOLD
```

Use one to ten distinct accounts. Amounts are decimal strings with up to seven places. Positions contain XLM pledged, USDC debt and the USDC quote for that exact lot. Supply the single USDC quote for all lots together, both oracle prices in the same unit, reserve factors in ten-millionths, a uniform modeled shock in basis points and any additional USDC request. HOLD indicates an existing aggregate or individual shortfall, LIMIT an excessive request, WITHIN_SCREEN a numerical screen only. Room is bounded by joint and individual capacity. A pool-wide request has no borrower allocation. No result proves execution, verifies a snapshot or authorizes a loan.

Read-only JavaScript and TypeScript client for Stellar pre-listing checks. The SDK verifies signed exit quotes and compares one hypothetical new loan plus existing debt with a shared limit. [Try it in the browser](https://splitproof.cc/sdk.html) · [See the separate on-chain test](https://splitproof.cc/liquidity.html#policy).

## Can two loans use the same bid?

[Run the two-borrower example](https://splitproof.cc/sdk.html#joint) or use the installed module with the signed example from this repository.

```js
import { SplitProof } from "@splitproof/sdk";
import report from "./examples/spy.json" with {type:"json"};
const input = {asset:"SPY", loanA:"4", loanB:"4", slippageBps:500, delaySeconds:0};
const r = await SplitProof.replayExits(input, report);
console.log(r.decision, r.comparison?.splitDecisions, r.comparison?.remainingForB);
// REJECT, [ 'PASS', 'PASS' ], '0.3358631'
console.log(await SplitProof.compareExits(input)); // live, may HOLD
```

Two equal $50 lots, no outstanding debt. Each must fit its individual limit. Combined debt must also fit the smaller of $70 and 90% of the combined quote after slippage. The SDK requires an exact double quantity within three seconds of the first quote. Missing, stale (live), or inconsistent data put the check on hold. The quoted gap is debt above raw proceeds, before stress or buffers. Signatures establish the source, not executable depth. This read-only simulation does not reserve liquidity.

## What does the cap cost?

[Try the 30-day worksheet](https://splitproof.cc/auctions.html#cost). This pure function takes principal and backstop debt from two matched outcomes in the same unit. The user supplies the rate, shock probability over the entire horizon, fraction recovered from backstop debt and incremental operating cost. This is a sensitivity analysis. It does not forecast a loss or sign a transaction.

```js
import { SplitProof } from "@splitproof/sdk";
const result = SplitProof.creditTradeoff({
  standard: "7", capped: "4.1868540",
  standardDebt: "2.2050004", cappedDebt: "0",
  annualBps: 1000, days: 30, eventBps: 300, recoveryBps: 5000, cost: "0"
});
console.log(result.breakEvenBps, result.net); // 210, "0.0099532"
```

Assume a single possible shock at period end and simple interest. Subtract interest forgone and cost from the difference in conditional debt multiplied by the shock probability and unrecovered fraction. Monetary strings have up to seven decimal places, basis points are integers from 0 through 10000 and the horizon is 1–365 days. We compare exact integers before displaying amounts truncated to seven places. The break-even probability rounds up to a basis point. A null threshold indicates no positive loss reduction or a threshold above 100%. Consider who earns interest and who bears losses before using this combined view.

## Install and reproduce a decision

Use Node 22.18+ and an ES module. No runtime dependencies, credentials or wallet. Version 0.11.0 is distributed as a self-hosted npm archive. Install the full URL.

```sh
npm install https://splitproof.cc/sdk/v0.11.0/splitproof-sdk-0.11.0.tgz
```

Save the following as `check.mjs` and run `node check.mjs`. The bundled observation is the second signed SPY round in the 19-transaction testnet recording. It can be verified offline.

```js
import { SplitProof } from "@splitproof/sdk";
import sample from "@splitproof/sdk/sample" with { type: "json" };

for (const [requestedLoan, existingDebt] of [[35, 0], [4, 0], [1, 4]]) {
  const input = { asset: "SPY", collateralUSD: 50, requestedLoan, existingDebt };
  const result = await SplitProof.replay(input, sample);
  console.log(result.mode, result.decision, result.availableCredit);
}
```

| Request | Existing debt | Available before request | Advisory decision |
|---:|---:|---:|---|
| 35 | 0 | 4.3332508 | REJECT |
| 4 | 0 | 4.3332508 | PASS |
| 1 | 4 | 0.3332508 | REJECT |

## Live mode

```js
import { SplitProof } from "@splitproof/sdk";
const request = { asset: "SPY", collateralUSD: 50, requestedLoan: "35" };
const result = await SplitProof.evaluate(request);
console.log(result.mode, result.decision, result.reason);
if (result.report) {
  const verified = await SplitProof.verify(result.report, "SPY");
  console.log("Signed observation", verified, result.observedAt);
  const second = await SplitProof.evaluate({ ...request, requestedLoan: 1, existingDebt: 4 }, result.report);
  console.log(second.decision, second.expiresAt);
}
```

A modern HTTPS browser with Web Crypto Ed25519 and JSON modules can import `SplitProof` from [the browser module](https://splitproof.cc/sdk/v0.11.0/index.js). In TypeScript, import `type Request` from the same npm package. Use numerical collateral sizes, not strings.

## API

- `SplitProof.assets` lists 47 supported ticker symbols. The client binds each ticker to its expected Stellar contract.
- `evaluate(input, report?)` fetches a signed study from [the public market endpoint](https://splitproof.cc/api/markets?asset=SPY), or checks a supplied JSON observation against the current time. Only the ticker enters the URL. Network timeout is 15 seconds. The application supplies debt for the same exit capacity. The SDK holds no positions and does not reserve capacity between calls.
- `replay(input, report)` uses the signed issuance time. Its output always has mode `replay`. A historical PASS must never be used for a current loan.
- `verify(report, asset)` returns a promise of a boolean. Checks the report schema, key, network, token and Ed25519 signature. It does not check current freshness.
- `coverage()` returns a verified signed mainnet screen for Blend Fixed v2.1 and BLNT Fixed V3 and 47 assets. It throws if data are unavailable, incomplete at pool level or at least 300 seconds old. Check each token feed separately. An oracle response of 104 means the oracle returned that error. A returned quote still requires an age check. The timeout is 45 seconds.

```js
const screen = await SplitProof.coverage();
const spy = screen.rows.find(row => row.symbol === "SPY");
for (const pool of screen.pools) {
  const answer = spy.feeds.find(feed => feed.id === pool.oracle);
  console.log(pool.id, pool.ledger, pool.reserves.includes(spy.id), answer?.state);
}
```

## Policy and results

Choose `collateralUSD` of 10, 50, 100 or 1000. Each has its own Horizon strict-send query. No interpolation. Provide a positive `requestedLoan` and optional nonnegative `existingDebt` (default 0) as numbers or decimal strings with up to seven fractional digits. Invalid inputs reject the promise. Timestamps are Unix seconds.

The ceiling is the smaller of 70% of collateral and 90% of USDC quoted, rounded down to seven places. Available credit subtracts outstanding debt with a floor of zero. This generalizes the $50 SPY test policy to the four supported sizes for local simulation. It assumes USDC at par. It does not model auction costs or guarantee a sale. The signed source is the embedded `report`. User inputs and the decision are local. A valid report has one publisher signature. No distributed quorum is claimed by this package.

| Decision | Reasons | Handling |
|---|---|---|
| PASS | WITHIN_LIMIT | Within the simulated limit only |
| REJECT | LTV_LIMIT, INSUFFICIENT_EXIT_LIQUIDITY | Reduce the request or reconsider the reserve |
| HOLD | NO_ROUTE, ROUTE_UNAVAILABLE | Distinguish no path from a failed query |
| HOLD | EXPIRED, FUTURE_REPORT, REFERENCE_HOLD | Recheck time, trading state and share count |
| HOLD | INVALID_REPORT, SOURCE_UNAVAILABLE | Do not fall back to cached approval |

Only use a current live assessment. Re-evaluate once `expiresAt` is reached. The window closes at the earlier of 60 seconds from observation and 300 seconds from reference time. Holdings changes, trading halts or a difference above 25 basis points between token bid and adjusted share bid can prevent an estimate. A held decision returns null for the credit fields. Decimal outputs use strings with seven places. A verified report may still be expired. No SDK method sends transactions or uses a secret key.

## Simulate a worse liquidation

```js
import { SplitProof } from "@splitproof/sdk";
import later from "@splitproof/sdk/later" with { type: "json" };
const loan = { asset:"SPY", collateralUSD:50, requestedLoan:"4", existingDebt:"0" };
for (const slippageBps of [500, 600, 2000]) {
  const r = await SplitProof.replayLiquidation({ ...loan, slippageBps, delaySeconds:0 }, later);
  console.log(r.decision, r.maximumCredit, r.shortfallUSD);
}
```

The later signed observation at 15:10:45 UTC quotes 4.7163130 USDC. At 5% slippage the ceiling is $4.0324475. At 6% it falls to $3.9900007. At 20% the sale itself would leave $0.2269496 unpaid on a $4 debt. The earlier bundled `sample` still covers $4 at 6%. Both examples are historical. [Compare the third quote on Blend testnet](https://splitproof.cc/sdk.html#blend).

Use `await SplitProof.liquidate({ ...loan, slippageBps:500, delaySeconds:5 })` for a new read. Supply a signed report as the second argument to evaluate it against the live clock. Use integer basis points from 0 to 10,000 and integer seconds from 0 to 86,400. Optional `depegBps` and `feeUSD` default to zero. Immediately recheck before any real lending decision. Delays advance the execution clock from evaluation or from historical issuance. No automatic price drift is assumed. At either freshness boundary the SDK returns HOLD with null projected proceeds and credit.

The SDK floors each conversion to seven decimals. It discounts the signed output for slippage, then applies the USDC discount, subtracts the flat fee and floors the result at zero. The lower of 70% of marked collateral and 90% of net proceeds sets the total limit. Available credit subtracts previous debt. Uncovered debt compares the entire resulting balance with net proceeds before the policy buffer. The source signature covers only `report`. The local `scenario`, base decision, hypothetical sale and policy outputs are unsigned. No trade is executed, no liquidation incentive or price path is inferred, and successful repayment is never guaranteed.

## Work on this package independently

```sh
cd sdk
npm ci
npm test
npm run demo
npm run live
npm pack
```

The first demo is offline. The live example reads reserves and signed reports without spending funds. See [examples/curator.mjs](examples/curator.mjs). The root directories separate this library, the web app and the Soroban contracts. The web build also packages the SDK for download. After that build, run `node test/install.mjs` from this folder to verify the archive checksum, offline installation and TypeScript declarations in a new consumer project. [Published SHA-256](https://splitproof.cc/sdk/v0.11.0/SHA256SUMS).

### Signed depth screen for 47 Stellar assets

```js
const screen = await SplitProof.depth("3.50")
const { base, stress, removed } = screen.rows.find(row => row.symbol === "SPY")
console.log(base, stress, removed)
const replay = await SplitProof.replayDepth(screen.report, "35.00")
```

Each asset uses a separate $50 lot. SDF and LOBSTR expose the same Stellar network through separate Horizon operators. Only match identical paths within 1% of the larger output. Take the lower quote. Never add the two prices. The stress removes every path sharing the best confirmed first market. A missing provider or unresolved disagreement yields HOLD. Two empty results yield REJECT. PASS covers the requested amount at 70% maximum LTV, after 5% slippage and a 10% buffer. It says nothing about actual listing, permissions or settlement. Live reports expire 60 seconds after collection begins and can be cached for 30 seconds. Recheck before acting. The SDK verifies the SplitProof signature and throws on a corrupt report, invalid input or failed live request. Use replay for historical inspection only.
