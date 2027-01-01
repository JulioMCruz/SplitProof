# Reading an existing lending pool

[Open the reader](https://splitproof.cc/pools.html) · [SDK math](../sdk/src/pool-exposure.ts) · [XDR and RPC reader](../web/src/pool-reader.ts) · [Saved observations](../web/public/pools)

[New in SDK 0.7.0 · Allocate a request to a borrower, reproduce the 48 cases and check administrative authority](REQUESTS.md)

A curator can check a pool before proposing a lending limit. The reader does not require an admin role or wallet. It never submits a transaction. It reads public state and simulates two read-only oracle calls.

## Reproduce the screen

With Node 24, from the repository root, run the following commands. The first read uses the archived observation. The rest contact Stellar mainnet.

```sh
cd web
npm ci
npm run read:pool -- public/pools/screen-CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO.json
npm run read:pool
npm run read:pool -- --examples
npm run read:pool -- CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO GBVTMFWR2PPGD3ZRP5C3PO5KDRHO5HNVINWUBSVCVTQAYTI6ITN72GEK
```

For another supported pool, pass its contract ID and optionally one to ten public positions. Export evidence in the browser and pass its path as the single argument to `npm run read:pool --`. Offline replay decodes the stored entries and checks the scenario. The bundle is unsigned. Matching calculations do not authenticate the file or the RPC provider. For a fresh observation, query the pool again. The CLI writes snapshots to the repository's target directory.

## What the reader recognizes

The reader requires an exact program hash, matching backstop and a true `Contracts(pool)` entry in a pinned factory at the same ledger as the reserves. A matching name or identical program alone is insufficient. The three supported deployment families are pinned in [pool-reader.ts](../web/src/pool-reader.ts).

| Saved example | Registration | What to expect |
|---|---|---|
| [Fixed v2.1](https://stellar.expert/explorer/public/contract/CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO) | [Blend v2.1](https://stellar.expert/explorer/public/contract/CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL) | Three qualifying positions |
| [YieldBlox](https://stellar.expert/explorer/public/contract/CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS) | [Blend v2](https://docs.blend.capital/mainnet-deployments) | Status 3, hold new credit |
| Fixed and YieldBlent | [BLNT V3, derived from Blend](https://github.com/BLNT-Protocol/blnt-contracts-v3) | No comparable position in these samples |

The default Fixed v2.1 accounts are the three from the [prior loan study](SETTLEMENT.md). This makes changes over time measurable. For other contracts the reader samples up to ten distinct accounts in one page of up to 150 USDC borrow events over 9,000 ledgers. A missing position, mixed collateral, additional liabilities or no qualifying events cannot establish pool-wide safety. Only XLM collateral and USDC debt are supported in this version. Additional assets require explicit decimal, oracle, issuer and route checks.

## Why two checks

The recorded Fixed v2.1 positions at ledger 66,293,714 total 11,532.2801790 XLM and 521.5609071 USDC debt. Separate bids would suggest 1,222.7889215 USDC. A single quote for the combined amount gives 1,222.7661056 USDC. That small gap does not justify cutting existing debt in this observation.

Press **Find first account shortfall**. The button tries successive whole percentage points. At a simulated 39% fall the joint cap remains 522.5206609 USDC, which exceeds aggregate debt by 0.9597538. However, one borrower owes 502.2668241 USDC and has an individual cap of 497.8415136. The SDK returns HOLD with a shortfall of 4.4253105. The surplus belongs to other accounts. This scenario does not claim a historical price fall, actual liquidation eligibility or realized loss.

The collector reads the [reserve list, reserve settings, stored rates and positions](https://github.com/blend-capital/blend-contracts-v2/blob/v2.0.0/pool/src/storage.rs) in a single RPC batch. It resolves reserve indices by address. It rounds collateral down and debt up using stored bToken and dToken exchange rates at 12 decimals. Unposted interest can change the result. The reserve panel includes the update times.

A valid comparison requires matching Horizon and pool ledgers, the expected issuer and exact input amounts. The two oracle calls must be within three ledgers of the snapshot and both observations within 15 minutes of collection. Price timestamps do not certify liquidity. After five failed attempts to align the quotes, the screen withholds a decision. It never substitutes a saved observation in response to a failed live read.

For the joint sale and each position independently, the SDK calculates the smaller of two ceilings.

- Exit proceeds times 95%, then 90%.
- Oracle collateral value times the lower of 70% and the product of the reserve factors.

The simulated haircut applies to both valuations. The largest of the shared shortfall and the sum of individual shortfalls controls the hold, without counting the same deficit twice. The reported room is bounded by both joint and individual limits. A new loan still needs a specific borrower, current protocol checks and a funded commitment. This model cannot approve a loan.

A standalone deployment can use the existing [SDK](../sdk/README.md) without the dashboard. The [testnet settlement](AFTER-EXPIRY.md) uses a separate controlled order, never a live mainnet quote.
