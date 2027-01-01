# Which borrower can use the remaining credit?

[Open the reader](https://splitproof.cc/pools.html) · [48 cases](requests.csv) · [SDK](../sdk/README.md) · [Loan policy](../sdk/src/pool-exposure.ts) · [Export verification](../web/src/account-review.ts)

## One decision for a Blend curator

A curator reviewing an increase can ask two different questions. Could all positions exit together? Could the applicant support the additional debt on their own? The advisory maximum is the smaller of the group’s remaining room and this account’s own limit less its debt. A deficit anywhere in the sample pauses additional requests. A missing route, stale feed, inactive reserve, unsupported position or unknown account cannot produce a positive decision for that position.

The borrower selector changes neither the balances nor the joint quote. The aggregate baseline already stops when any current debt exceeds its limit. It has no borrower allocation for a new request. The new rule also asks whether the particular borrower would cross that boundary **after** the requested increase.

| Fixed v2.1 public ledger | Combined room | A’s room | B’s room | C’s room |
|---|---:|---:|---:|---:|
| [66,293,714](../web/public/pools/screen-CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO.json) | 335.0303401 | 8.8885411 | 313.8668049 | 12.2749941 |
| [66,293,898](../web/public/pools/fixed-66293898.json) | 335.2529374 | 8.8932675 | 314.0788782 | 12.2807917 |

Units are USDC. At the first ledger, A could request 8.8885411 under the model. Another 0.0000001 would exceed the account limit. A 10 USDC request requires a reduction of 1.1114589. At 10% simple APR over 30 days that difference could forgo 0.0091352 USDC of gross lending interest. We floor the difference times APR times 30/365 to seven decimals. The estimate assumes all of that amount would earn the input rate and ignores utilization, fees and defaults. It is neither protocol revenue nor an observed saving.

The two observations are about 15 minutes apart and cover the same three borrowers. Try 1, 5, 10 and 20 USDC separately at each ledger. The group would admit all 24. Six change under the account rule. Both observations limit A at 10 and 20 and C at 20. A uniform 39% cut to the price and quote leaves a positive group surplus, but B already has a shortfall. Both rules hold all 24 stressed requests. Do not sum hypothetical alternatives or infer how often this happens in the market.

## Reproduce without a wallet

From the repository root with Node 24, run the following commands.

```sh
cd web
npm ci
node read-pool.mjs --study | diff - ../docs/requests.csv
node read-pool.mjs public/pools/fixed-66293898.json GBVTMFWR2PPGD3ZRP5C3PO5KDRHO5HNVINWUBSVCVTQAYTI6ITN72GEK 10 0 1000
```

For a local observation, the optional arguments are account, requested USDC, shock in basis points and annual rate in basis points. To reproduce a downloaded review, pass its path alone to `node read-pool.mjs`. The CLI recomputes the data, group decision and account review, rejecting inconsistent results. Older unallocated exports still replay. A consistent unsigned file does not authenticate history. For a fresh read click **Read mainnet**. Live results clear after 60 seconds or earlier if the 15-minute price window ends. An archived observation only describes its ledger. [Input validation and coverage](POOLS.md).

For a queue, pass every request to `SplitProof.poolRequests` in a single call. Accepted amounts consume both shared and account room in order. A smaller counteroffer consumes nothing until submitted. No capacity is reserved outside the simulation. The issuer or lender would still have to authorize, execute and reprice actual loans.

## Enforcement depends on the administrator

| Scope | Existing evidence | What it proves |
|---|---|---|
| Mainnet reader | [Pool code and registration](../web/src/pool-reader.ts) | The ledger contains the pool administrator. A read has no authority to change pool status, oracle, reserves or loan balances. |
| One route | [11 transactions](CREDIT.md) | A 35 tUSD direct loan succeeded while a controlled position held 35 and drew 4. Other routes remain possible. |
| Managed pool | [19 policy transactions](POOL-POLICY.md) | A dedicated administrator can open and close its own pool inside one invocation. Pausing also affects deposits. |
| Competing draws | [18 joint transactions](JOINT.md) | Two separate accounts share one budget. |
| Funded buyer | [Four experiments](AFTER-EXPIRY.md) | The controlled testnet contracts handle expiry, repayment and fills. A test faucet supplies liquidator capital. One GitHub administrator controls both witness jobs. |

**New local permission test.** Run `make build`, then `cargo test --locked -p committed independent_pool_requires_its_own_administrator`. The [test](../contracts/committed/tests/market.rs) registers another copy of the vendored Blend WASM, a test backstop and a different administrator. After registration, each status change uses scoped mock authorization. With no signer or only the borrower, lender or maker, a change from status 0 to 4 fails and status stays 0. With the administrator it succeeds, preserving the oracle address. This is a local authorization check. No permission was requested on a public pool.

The [committed bid contract](../contracts/committed/src/lib.rs) only constructs a new testnet pool. It cannot attach to an existing independent pool. A [separate gate](PERMISSIONS.md) demonstrates reversible delegation on a previously funded testnet pool with a fixed cap. The mainnet use case is a read-only review before proposing a credit change. A production control would need explicit authority and a separate integration review. Price anomaly protection and shared liquidity checks answer different questions. Even an accurate oracle cannot ensure that a buyer will fund both exits.
