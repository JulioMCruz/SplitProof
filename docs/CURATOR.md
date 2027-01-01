# Would a Blend curator cut this loan?

[Run the interactive test](https://splitproof.cc/#depth) · [Recorded inputs](../web/src/blend-depth-sample.json) · [Replay code](../web/src/blend-depth.ts) · [Watch the product](https://splitproof.cc/auctions.html#pitch)

A curator deciding whether to expand a borrowing limit needs to know how much cash would be available if several positions unwound together. A price alert measures a change in the asset price. This test isolates a different risk by changing only the proceeds from a single joint sale.

## Try the 100 USDC request

Select B. Start at **Recorded**, then select **−45%** and **−55%**. Export the result. From a repository checkout run `node verify.mjs` with Node 24 and npm to reproduce the default example and the first basis point where the decision changes.

| Joint proceeds cut | Price shock | Individual room | Shared room | Result for B |
|---|---:|---:|---:|---|
| Recorded | 0% | 313.8668049 | 335.0303401 | Fits 100 USDC |
| 40.54% | 0% | 313.8668049 | ≥100 | Still fits |
| 40.55% | 0% | 313.8668049 | <100 | Reduce |
| 45% | 0% | 313.8668049 | 53.4448539 | Offer 53.4448539 |
| 55% | 0% | 313.8668049 | 0 | Pause all requests, deficit 51.1016481 |

The sample uses three public accounts at Blend Fixed v2.1 ledger 66,293,714. No one requested this loan. The SDK holds the XLM and USDC prices, individual path quotes, factors, balances and liabilities constant. It resets price stress to zero. It multiplies the joint quote by the retained fraction, floors to seven decimals, applies the 5% slippage allowance and 90% advance rate, then subtracts debt after the collateral cap. Any account or group deficit pauses the sample. Otherwise the smaller of account room and group room limits the request.

The historical quote is indicative. The 45% reduction is a counterfactual, not an observed Blend loss or a forecast. The exported JSON is unsigned. Its snapshot hash identifies the original source only. It carries no borrowing authority. The [contract experiment](UNDERWRITE.md) uses price stress and a funded bid in a different market.

## What a desk can adopt

| Step | Access and responsibility | Failure boundary |
|---|---|---|
| Screen a position | Read public pool and oracle data. No wallet, pool keys or delegated rights. | If the reader cannot align observations, stop. A historical example stays labeled. |
| Review an offer | The API issuer signs a supported request. A reviewer records the decision locally. A [second application](../integrations/credit-desk) checks signatures and the history checkpoint. | A quote expires in at most 60 seconds in live mode. Obtain a new one. An archive cannot authorize payment. |
| Enforce a limit | A lender with control over every draw path authorizes admission. [Soroban](../contracts/committed/src/ticket.rs) checks the issuer, book, terms, funding and limit. The borrower authorizes one draw. | An unrestricted route around the check defeats enforcement. Our controlled pool is on testnet. No third-party pool has delegated administration. |

An operator can start by running the reader alongside its existing credit review and keeping the signed record for comparison. Mandatory controls require pool governance over all draw routes, an authenticated updating book, independent witness administration and reviewed key rotation. No multi-signature configuration has been deployed for an external operator.

## What protection costs

In a separate [paired liquidation study](https://splitproof.cc/auctions.html#commitments), four auctions shifted 2.2050004 tUSD of debt to the standard pool’s backstop and zero to the capped pool’s backstop. The capped pool issued 40.19% less credit. [Change recovery and interest](https://splitproof.cc/auctions.html#cost) before treating this as an economic benefit. The debt transfer is exposure, not a realized dollar loss.

See [pool permissions and the reversible handover](PERMISSIONS.md) before choosing an enforcement path.
