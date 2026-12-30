# Estimate collateral with QQQ

A pool curator can check QQQ before listing it. The [operator page](../web/operators.html#qqq) uses the same read-only component as the standalone module. Switch among the 47 tracked assets. Source coverage does not guarantee a current price.

## Review a request

A curator can open **Market data**, choose a ticker and check the capacity for that asset. The widget makes its own read. Adjust tokens, LTV, outstanding debt, the requested increase and the maximum price age. The widget compares cents using integer arithmetic. A hold clears capacity. It cannot produce a positive recommendation. The local price limit defaults to five minutes and can be extended to 30 minutes or 24 hours without changing the on-chain oracle. An observed quote expires within 60 seconds or earlier at a known deadline.

The widget event and JSON download include `maxPriceAgeSeconds` and `comparison`. The latter contains the state (`within`, `above`, `invalid` or `hold`), requested cents and unsigned difference in cents. The event and export identify the result as advisory with `poolCalled` set to false. A hold preserves the requested amount and supplies null amounts for the limit, capacity and difference. Invalid amounts cannot be exported as an estimate. Source failures without an observation disable export entirely. The CLI below still uses the original 24-hour ceiling.

## Reproduce a quote

From the repository root with Node 22.18 or later, run these commands.

```sh
cd web
npm ci
npm run --silent quote -- QQQ 10 70 1000
```

Arguments are ticker, token quantity, assumed loan-to-value percentage and current debt in test dollars. They are local inputs. No account, wallet, user position or transaction is required. Only the token identifiers are used in the public source requests. Rates, fees, caps, liquidity and pool rules can reduce actual borrowing capacity.

The [sample](../web/src/qqq-sample.json) from December 30, 2026 used the following inputs.

| Reading | Value |
|---|---:|
| Robinhood Chain and Stellar testnet counts | 1.001904344008846442 shares per token |
| Testnet oracle price | $669.1617078 per token |
| 10 tokens, rounded down | $6,691.61 |
| Limit at an illustrative 70% LTV | $4,684.12 |
| Remaining after $1,000 debt | $3,684.12 |

The published oracle price already includes the share count. Multiplying it a second time would overstate collateral. [The calculation](../web/src/pool-quote.ts) uses integers and rounds down to cents at both steps. Debt can bring remaining capacity down to zero. A missing or invalid reading returns null capacity instead.

[The market snapshot](../web/src/market-snapshot.json) associates QQQ with $252,453 of borrowing in one Morpho market on Robinhood Chain by exact collateral address. It is a dated observation on a different network. It gives a curator a candidate for review. It does not establish demand for SplitProof, fees, users or capital at risk on Stellar.

## Add it to an existing page

Run `npm run build` in `web`. Copy `dist/widget/splitproof.js` to your own web server alongside your HTML. Serve over HTTP locally or HTTPS. No changes to the pool admin or installed price oracle are necessary for this display.

```html
<script type="module" src="./splitproof.js"></script>
<splitproof-quote symbol="QQQ" tokens="10" ltv="70" debt="1000"></splitproof-quote>
```

If the host uses Content Security Policy, its connect-src must permit `https://rpc.mainnet.chain.robinhood.com` and `https://soroban-testnet.stellar.org`. The component uses Shadow DOM. It reads the attributes when connected. A new selection or refresh clears the old estimate. Fields update the calculation locally.

Listen for the bubbling `splitproof-quote` event. For example, register the listener in the host application's JavaScript before loading the module.

```js
document.addEventListener("splitproof-quote", ({detail}) => {
  const usable = detail.state === "estimate" && Date.now() < detail.expiresAt * 1000
  console.log(detail.symbol, usable ? detail.availableCents : null)
})
```

All monetary outputs ending in Cents are decimal strings or null. Check expiry again when displaying cached data. The CLI exits with 0 for an estimate, 1 for a hold, and 2 for an unsupported asset or incomplete read. An estimate with zero available capacity still has exit code 0. Always inspect the amount.

## Boundaries

- The [comparison](../web/src/watch.ts) checks the original and copied counts, including upcoming changes. A mismatch, an announcement, a read failure or unavailable price suppresses the estimate. The two networks are read independently, without a shared atomic snapshot.
- A quote lasts at most 60 seconds, subject to the next hourly confirmation deadline (:28 UTC, after the :23 report), count expiry and price expiry. The widget holds from the missed deadline until a fresh confirmation arrives. See [early refusal](EARLY.md). The [testnet listing policy](../scripts/live.sh) allows six hours for counts and one day for prices. The separate [missing-report drill](MISSING-REPORT.md) uses an accelerated on-chain count limit of 60 seconds.
- Both sources can miss the same event. A browser or CLI response is advisory and must never authorize a loan. Only on-chain rules can enforce the pause.

## Read a reference case

[QQQ operator report](https://splitproof.cc/operators.html?asset=QQQ#qqq) · [Live JSON](https://splitproof.cc/api/risk?asset=QQQ)

```sh
curl -fsS 'https://splitproof.cc/api/risk?asset=QQQ'
```

Use exactly one uppercase ticker from the 47 supported assets. This Ed25519-signed reference case uses 10 tokens, 70% LTV, $1,000 existing debt and a $2,000 request. It never submits a transaction. Market context is a dated snapshot for 12 assets and null otherwise. The quote is read separately on demand and may be cached at the edge for up to 10 seconds. Use the widget for custom amounts.

Treat read failures, non-200 responses, missing fields, ticker mismatches, expired observations and any state other than `estimate` as unavailable. Even a current estimate does not authorize a loan. Check `expiresAt` against Unix seconds before displaying it. A stale price returns HTTP 200 with `state: hold`. An unknown asset returns 400 and a failed upstream read returns 503. The example uses Stellar testnet. The external debt figures come from Robinhood Chain.

For the historical inputs, request [the signed QQQ replay](https://splitproof.cc/api/risk?asset=QQQ&case=morpho). See [verification and pilot methodology](PILOT.md). The editable widget's local export remains unsigned.
