# SplitProof

**Two borrowers. One funded buyer.** A Blend risk desk can get both prices right and still count the same exit twice. SplitProof limits the next draw to the cash that remains. A 60 tUSD buyer backs 42.75 for B and 8.55 for C. Ask for one unit more and Soroban refuses. [Trace all 23 calls](https://splitproof.cc/#funded).

**[What if C stops signing?](https://splitproof.cc/#workout)** C agrees to a fixed sale at draw. After maturity a keeper repays Blend in 70 seconds from draw, returns 1.4499998 tUSD to C and delivers 20 tLOT for 10. No second borrower signature. A matched Blend auction costs 0.5311 per unit at tick 161 versus 0.5000 committed. Both buyers lose at the shock price. Waiting to tick 172 reverses the unit-cost advantage in a 200-fill local replay. [Check 24 testnet transactions](docs/WORKOUT.md) with `node verify.mjs --workout`.

Curators can sign a recommendation without pool admin rights. Execution needs opt-in custody. One operator ran the matched test with five temporary keys, two dedicated Blend v2 pools and synthetic assets. Mainnet is read-only.

**[Follow the money on Stellar](https://splitproof.cc/#funded)**. With the oracle price fixed and joint proceeds down 45%, Soroban computes B’s limit and checks a buyer’s deposit before paying through Blend v2. B borrows 42.75 against 50 of a 60 tUSD bid. C still has 10.6948539 of group room. Asking for 10 fails. Even 8.5500001 fails. Exactly 8.55 clears. The buyer pays 50 + 10 once, receives 120 tLOT and both debts close. With a 70 bid the group limit binds first. [Replay all 23 transactions](docs/FUNDED.md) with `node verify.mjs --funded`.

A desk can run the SDK without admin access. Execution uses a dedicated testnet pool, historical positions and synthetic assets. One operator controls all four signers. These earlier sales require borrower approval at close. External demand remains unproven.

**[When does 100 USDC stop fitting?](https://splitproof.cc/#joint-depth)** At 40.54% less joint liquidity, B still fits. At 40.55%, Soroban returns 99.9680473. The price never moves. [Eight Stellar testnet transactions](web/public/joint-depth.json) cover deployment, six recommendations and recovery. No funds moved through the contract.

**[Check the issuer before signing](https://splitproof.cc/#handoff)**. A separate Blend desk reads the pool and oracle itself. [Two RPC providers](docs/DIRECT.md) matched ten entries and both prices at ledger 66,296,302. Signed exit quotes remain indicative. Run `node verify.mjs --joint-depth` for the saved check, testnet receipts and all 9,901 cuts in a local WASM replay.

**[Sign a credit decision without pool admin](https://splitproof.cc/#depth)**. A Blend risk desk can review 100 USDC, recommend 53.4448539 or pause, even if governance controls the pool. Read public balances, sign locally and [verify in a separate Node app](docs/ADVISORY.md). The app recomputes the amount, checks both signatures and rejects duplicate orders. No wallet or loan. Our internal demo uses a temporary reviewer key.

**[SDK vs Soroban](https://splitproof.cc/sdk.html#parity)**. Run `node verify.mjs`. All 40,004 integer amounts match over 10,001 stress levels for borrower A on one fixed book. The deployed WASM ran locally. Two decisions also ran on Stellar testnet.

**[Can a Blend operator take control back?](https://splitproof.cc/pools.html#mandate)** An existing testnet pool lent before SplitProof was installed. Its operator delegated admin, three direct routes closed, the gate paid 53.4448539 tUSD once and the operator took back control. We ran two keys in separate processes on one machine. [Four mainnet pools](https://splitproof.cc/pools.html#control) stay read-only. [Verify 37 receipts](docs/PERMISSIONS.md) with `node verify.mjs --mandate`.

**[Try the 100 USDC request](https://splitproof.cc/#depth)** with three recorded Blend Fixed v2.1 positions. Keep prices and individual quotes unchanged. Cut only joint sale proceeds by 45%. Borrower B’s offer drops to **53.4448539 USDC**. At 55% all lending pauses. Export the simulation or run `node verify.mjs`. [How a desk can adopt it](docs/CURATOR.md).

**[Watch Soroban reject a valid signature](https://splitproof.cc/auctions.html#pitch)**. With one basis point less stress, the same order pays once. [12 testnet receipts](https://splitproof.cc/pools.html#ticket).

**What the cap costs.** In [four matched testnet liquidations](https://splitproof.cc/auctions.html#commitments), the standard pool passed 2.2050004 tUSD of debt to its backstop. The capped pool passed zero and issued **40.19% less credit**. [Change the economics](https://splitproof.cc/auctions.html#cost).

**What works today.** [Read real Blend positions](https://splitproof.cc/pools.html) without a wallet. Sign a decision and verify it in [another app](integrations/credit-desk). Mainnet is read-only. Enforcement requires a managed pool. Our internal pilot uses synthetic funds on Stellar testnet.

## Verify from a checkout

```sh
node verify.mjs
```

Node 24+ with npm. No keys or wallet. The command checks the programs, signatures, local decision history and credit calculation, then confirms **34 transactions** on Stellar testnet. It installs locked dependencies in a temporary directory if needed. Run `node verify.mjs --offline` for saved evidence only, with installed or cached dependencies. [How to read the result](docs/UNDERWRITE.md) · [Product video](https://splitproof.cc/auctions.html#pitch).

**Can A borrow 10 USDC?** Three real Blend positions have 335.03 USDC of combined room. A has only 8.8885411. SplitProof gives a curator a signed counteroffer that another application can verify without trusting the dashboard.

[Try the signed proposal](https://splitproof.cc/pools.html#proposal) · [Public API](https://splitproof.cc/api/proposals?mode=example&borrower=A&amount=10) · [SDK 0.11.0](sdk/README.md) · [Product video](https://splitproof.cc/auctions.html#pitch) · [Receipts](https://splitproof.cc/auctions.html#after-expiry)

**Verify it in one minute.** Select **Get signed proposal**, then **Check a changed amount**. The SDK rejects the altered copy. Download the original and verify it offline. Switch from the recorded example to **Read mainnet** for a fresh result that expires in at most 60 seconds. An optional second signature acknowledges review. The browser uses a temporary demo key. The public reader and local log cannot authorize loans. [Node consumer and request format](docs/PROPOSALS.md).

**Shared liquidity.** A group surplus can hide a weak account. Two individually sound loans can also count the same buyer twice. The SDK checks both limits and spends the shared budget once per accepted request. On Stellar testnet a Soroban contract holds a funded bid across two loans, two liquidations and the final refund. The mainnet reader is advisory.

**Try it in 30 seconds.** Switch A to B. The same 10 USDC request now fits. In [48 scenarios](https://splitproof.cc/pools.html#study) on two observations, the account check changes 6 of 24 decisions at recorded prices. Select **Find first account shortfall**. At a simulated 39% drop, the sample still clears by 0.9597538 USDC but B is short 4.4253105. Both rules pause all 24 stressed requests. These are hypothetical requests on three XLM/USDC accounts, not customer loans.

**What can a curator actually enforce?** [Compare the routes](https://splitproof.cc/pools.html#control). A direct testnet draw of 35 succeeded while the guarded route limited another position to 4. A managed pool can restrict direct draws. A new [local test of an independent Blend pool](contracts/committed/tests/market.rs) checks that only its administrator can change status in the tested calls. Reading a public pool grants no such power. [Reproduce every decision and its interest cost](docs/REQUESTS.md).

## How to run

[Try recovery in the browser](https://splitproof.cc/#workout) or use `node verify.mjs --workout` from the root. Run `node verify.mjs --funded` for the earlier voluntary closes. No private keys are needed.

Use Node 24 from the repository root. No keys or environment variables are needed for the demo.

```sh
cd web && npm ci && npm run dev -- --open /
```

[Pool inputs and limits](docs/POOLS.md) · [Four separate testnet runs](docs/AFTER-EXPIRY.md) · [What to repeat](docs/CONTINUITY.md)

| Experiment | What happened | Evidence |
|---|---|---|
| Two matched pools, four auctions | Standard lending moved 2.2050004 tUSD to the test backstop. The capped pool moved zero, issuing 40.19% less credit. | [22 receipts](web/public/commitments.json) |
| Renew, expire, pay before an auction | Both borrowers repaid. The full deposit returned to the buyer. | [16 receipts](web/public/renewal.json) |
| Renew, expire, liquidate | Two separate liquidators filled both auctions with the same renewal program. Only unspent cash returned. | [19 receipts](web/public/liquidation.json) |
| Recover an unfilled auction | In a separate build, each borrower paid in full and cancelled an open auction in the same operation. | [18 receipts](web/public/rescue.json) |

These are controlled tests with synthetic assets and a simulated shock. The mainnet reader recognizes Blend v2, v2.1 and the separate BLNT V3 derivative by factory and program. It screens sampled XLM collateral and USDC liabilities. No mainnet pool runs our test contract.

## Follow the money

[Four auction fills](https://splitproof.cc/auctions.html#commitments) · [Renewal and refund](https://splitproof.cc/auctions.html#renewal) · [YieldBlox on mainnet](https://splitproof.cc/incident.html)

The first test used two matched Blend v2.1 pools and one buyer with a separate deposit per pool. Both borrowers got credit. We report backstop liabilities, not realized losses.

| Pool | Bid deposit | Lent | Cash repaid | Buyer paid | Buyer refund |
|---|---:|---:|---:|---:|---:|
| Standard | [4.8969057](https://stellar.expert/explorer/testnet/tx/d9deebf43bc51e58a82ea00d8742b377fc33052906638187dc1c17b68e1f1508) | 7.0000000 | 4.7950008 | 4.8969056 | [0.0000001](https://stellar.expert/explorer/testnet/tx/2fb1a4fd11e23b59313b6ef27d65d00aadfaa8974f9f042bd67f3f73aee9abd2) |
| SplitProof | [4.8969057](https://stellar.expert/explorer/testnet/tx/b10b2c13ed2992aadf99e3f3d90f65207c279ad4bc5f03fbfbcb5ccaf810f0f2) | 4.1868540 | 4.1868544 | 4.2603024 | [0.6366033](https://stellar.expert/explorer/testnet/tx/9d584edfe5ccdf3926bfb8e672fbabdd07ce5d7d593c03321b7b74dd8114661b) |

[Receipts, assumptions and rerun instructions](docs/COMMITMENTS.md) · [Auction contract at deployment](https://github.com/JulioMCruz/SplitProof/blob/e6f8746ceb99fbdb963df605e0b1f1b334b1e8e9/contracts/committed/src/lib.rs) · [Two signing jobs](https://github.com/JulioMCruz/SplitProof/actions/runs/53048576068) · [Audit the receipts](web/src/committed-proof.ts)

## When is less credit worth it?

At 10% APR, the 2.8131460 tUSD withheld costs 0.0231217 in gross interest over 30 days. With 50% backstop recovery and zero incremental cost, a 2.10% chance of this shock over the same period covers that cost in our model. Change the assumptions in the [curator worksheet](https://splitproof.cc/auctions.html#cost). The event rate is hypothetical.

The [renewal contract](contracts/committed/src/lib.rs) binds the expiry to signed terms and blocks early withdrawal even after expiry while a loan remains open. [The test rejects withdrawal with two loans open, then one](contracts/committed/tests/market.rs). The [renewal receipts](web/public/renewal.json) track the deposit from one signature round to the next through voluntary repayment. [Scoped authorization tests](contracts/committed/tests/market.rs) cover the lender, buyer, borrowers and liquidator. A missed auction window can leave funds locked. Both witnesses share a repository administrator. This is a testnet benchmark.

## Why a curator would check before listing

On February 22, 2026, the YieldBlox pool paid out 1,000,196.7040837 USDC after receiving USTRY collateral. The previous UTC day saw only 182.1328489 USDC traded in that direct pair. The [incident study](https://splitproof.cc/incident.html) links four Stellar mainnet transactions and 30 days of data. Historical turnover cannot establish available bids. Without a verified commitment the proposed rule holds new credit. We cannot quantify any loss it might have prevented.

## Earlier experiment with one combined position per pool

We replayed the same quote in two Blend v2.1 pools on Stellar testnet. One aggregate position per pool, the same synthetic price drop and the same prefunded test bid. Both auctions settled.

| Pool | Lent · tUSD | Repaid to pool | Debt to test backstop |
|---|---:|---:|---:|
| [Standard credit](https://stellar.expert/explorer/testnet/tx/2ed4db74c68ccec92723050142a11f73f9ac7e129d307d7128be6c261eb1fbab) | 7.0000000 | 4.7950008 | **2.2050004** |
| [SplitProof](https://stellar.expert/explorer/testnet/tx/e9d23208a5253f47c691d4dad58aeb18c017b2564eede8a0dcf9844d20035111) | 4.1868543 | 4.1868546 | **0.0000000** |

The protected pool issued 2.8131457 less tUSD. A late buyer can still leave debt. [Inspect all nine transactions and replay the experiment](docs/SETTLEMENT.md). The test buyer was funded with synthetic tokens. No trade took place on mainnet.

**Does every market need a tighter cap?** Three [real Blend positions](https://splitproof.cc/auctions.html#book) at Stellar mainnet ledger 66,292,134 had 11,532.2801765 XLM in collateral and 525.6783084 USDC in debt. Quoting the full collateral together reduced proceeds by just 0.0027683 USDC. Both quotes and positions were observed at the same ledger. The debt was covered.

**Would you list SPY?** In a separate mainnet screen at 21:05 UTC on Dec 31, only SPY covered a $3.50 loan per $50 lot. 36 assets failed and 10 lacked confirmation. After removing all routes through SPY’s best confirmed first market, its limit fell from $3.94 to $0.36. No asset passed. Inspect the [signed screen](web/public/depth.json) and [reproduce the policy](docs/DEPTH.md). SDF and LOBSTR are separate providers observing the same Stellar liquidity. The outage is simulated. If a backup route is required, defer the listing until it quotes at least 4.0935673 USDC. The screen shows the remaining gap and lets you test one unit above the limit.

## Earlier two-wallet test with a first-come allocation

A **Blend pool curator** can screen a stock reserve before listing it and enforce a debt limit across borrowers. Even a correct oracle price does not tell a curator how much USDC a forced sale could raise. SplitProof quotes the exact combined quantity on Stellar, then checks that quote and both accounts’ existing debt **inside the borrow transaction** on Blend v2.1 testnet.

| One signed observation · Dec 31 UTC | Result |
|---|---:|
| Sell one 0.0688494 SPY lot on Stellar mainnet | 4.6509106 USDC quoted |
| Count that depth twice | 9.3018212 USDC assumed |
| Quote the exact 0.1376988 SPY together | **4.8969057 USDC quoted** |
| Pool limit after 5% slippage and a 10% buffer | **4.1868543 tUSD** |
| [A borrows 3.50](https://stellar.expert/explorer/testnet/tx/2b76568b6eea1363d731ce6257695ed5a83b345b84d38c01bbd6993e9b5180a1) · debt rounded up at B’s request | 3.5000001 tUSD owed |
| [B asks for 3.50](https://stellar.expert/explorer/testnet/tx/5aed0f86e834bcbb90f21706259fad0d3313c9b43db42d9d96d5e49537f32aa7) · [B tries 0.6868543](https://stellar.expert/explorer/testnet/tx/53ff1d96fd690c39eeee0fe576c26782eb6e6677e469af68d0349943b56cc147) | Both refused, no transfers |
| [B opts into a smaller loan](https://stellar.expert/explorer/testnet/tx/9b77f6d38b4c1e0c044a78a04123108c33ee41c2b638aede018ddd2ba1f82692) | **0.6868542 tUSD transferred** |

The contract reads Blend debt shares, checks the publisher and two witness signatures, and opens and closes the pool around a single transfer. A duplicate witness failed. The old quote expired, both accounts could repay, and a fresh quote restored credit 20 seconds after the refusal. [Reproduce the test](docs/JOINT.md) · [Soroban code](contracts/pool-policy/src/joint.rs) · [Independent verifier](web/src/joint-receipts.ts).

Mainnet supplied indicative quotes only. No sale occurred. The two test wallets deposited 0.08 tSPY each, enough to cover each quoted lot. In that earlier test both witnesses ran on one machine. Neither of the Blend Fixed v2.1 and BLNT Fixed V3 screened on mainnet listed any of the 47 stock and fund tokens. This is a pre-listing tool and a controlled testnet pool, with no claim of adoption.

[Try different amounts in the SDK](https://splitproof.cc/sdk.html#calculator) · [Check live liquidity](https://splitproof.cc/liquidity.html) · [Review the mainnet screen](https://splitproof.cc/operators.html#listing-evidence)

## The route stayed open. The decision changed.

[Reprice the same loan after 15, 30 or 60 seconds](https://splitproof.cc/sdk.html#window). We requested a Stellar Horizon sale quote for the same quantity of SPY every 15 seconds for 40 minutes. All 161 reads returned a route. At a 5% haircut, **5 of 40 decisions flipped in 30 seconds**. Two went from pass to reject, three the other way. The curator needs to recheck depth before lending even when a route still exists. These are indicative quotes for one deliberately borderline request, with no sale or claim of market-wide failure rates.

## Separate stress test · One wallet, one quote, two decisions

Open the [testnet recording](https://splitproof.cc/sdk.html#blend) and select **Verify 19 transactions**. No wallet or setup. We took one signed mainnet quote on December 31 and chose a loan between two limits to test the boundary. The pool uses unmodified Blend v2.1 code and test assets.

| What we tried | What Blend did | Ledger receipt |
|---|---|---|
| Borrow 3.9670780 tUSD with a 6% worse exit | Refused. Limit 3.9460882 | [No debt created](https://stellar.expert/explorer/testnet/tx/a4b049b44e901324f84bad8dd350b699ba69652a53f06f1f09343321b50cc5ae) |
| Same loan, 5% worse exit | Lent. Limit 3.9880679 | [Transfer and lock](https://stellar.expert/explorer/testnet/tx/4a7c8d11a1e63814efc38ee64c7843d53e8bcfa54a664c1c812715a036693e42) |
| Another borrower asks for 1 tUSD | Refused. Combined debt exceeds the limit | [Shared limit](https://stellar.expert/explorer/testnet/tx/a26dc8c396d656c444f77d6d58a203b0c801a3976c7ebd5f87a240ed8ad3b822) |
| Reuse the quote after 69 seconds | Credit stopped. Repayment worked. A fresh quorum restored lending 25 seconds later | [Expired](https://stellar.expert/explorer/testnet/tx/16b99e636e4526fb9562a7e737f2b85e54815f573c1452f319cad2122dae6b4f) · [Recovery](https://stellar.expert/explorer/testnet/tx/fef0eefdfa35e2668f91346fea4022fe717d0016c34303bc4b7e300a17728af5) |

The [Soroban administrator](contracts/pool-policy/src/lib.rs) requires two distinct signatures, checks quote age and applies at least 5% slippage. Total debt cannot exceed the lower of 70% of collateral and 90% of stressed proceeds. Direct, allowance and flash borrowing failed before and after the loan. The SDK independently reproduced all four decisions. The [verifier](web/src/policy-receipts.ts) checks the deployed code, signatures, ledger results, transfers and pool status.

## Why screen a token you might decline?

Neither of the [two mainnet pools we checked, Blend Fixed v2.1 and BLNT Fixed V3](https://splitproof.cc/operators.html#listing-evidence) listed any of the 47 stock and fund tokens screened. A curator evaluating a proposal can reject it with a dated quote, record the missing depth and repeat the check before creating a pool. For a $35 loan under the 5% stress above, the route would need to quote at least **40.9356726 USDC**. The observed route delivered an indicative quote of just 4.6644070. **Keep this reserve unlisted at that size.**

[Compare four sale sizes](https://splitproof.cc/liquidity.html), export a signed report or embed the [read-only SDK](sdk/README.md). A [separate snapshot](web/src/market-snapshot.json) found $877,261 borrowed against 12 of these assets on Robinhood Chain. That sizes the external use case. Demand on Stellar remains unproven.

## Verify the receipts

Use Node 24 from the repository root. Commands with --offline use saved receipts after installation. Other verification commands query public networks. None spends funds.

```sh
cd web
npm ci
npm run verify:liquidation -- --offline
npm run verify:rescue -- --offline
npm run verify:renewal -- --offline
npm run verify:renewal
npm run verify:bids -- --offline
npm run verify:bids
npm run verify:incident
npm run verify:settlement -- --offline
npm run verify:settlement
npm run verify:joint -- --offline
npm run verify:joint
npm run verify:policy -- --adverse --offline
npm run verify:policy -- --adverse
```

[Download the separate stress-test WASM](https://splitproof.cc/wasm/pool-policy-adverse.wasm) · [SHA-256](https://splitproof.cc/wasm/SHA256SUMS) · [Rebuild instructions](docs/ADVERSE.md) · [CI](https://github.com/JulioMCruz/SplitProof/actions)

```text
efada24a592e72d7bc8bd44c28f604c9f141325dfd9aa7bb2ffa8d2bc9690659
```

## Limits and supporting evidence

The mainnet exit is indicative. Only test assets changed hands. The funded bid uses two GitHub runners. Earlier experiments use two witness processes on one host. Both setups share an administrator and use a demo backstop. Its default lock also restricts deposits. The SDK models delay, fees and USDC discounts locally. A missing route or expired observation returns HOLD. No production lending or customer adoption is claimed.

- [Stock splits](https://splitproof.cc/?pitch=1). If a share count changes before the price, the SEP-40 oracle withholds a valuation. Across [85 historical events](EVIDENCE.md#tested-on-what-really-happened), 76 reopened automatically and nine required review.
- [QQQ monitoring](https://splitproof.cc/operators.html#pilot-panel). After 83 missed minutes, the [signed checkpoint](https://splitproof.cc/observations/pilot-signed.json) shows 60 consecutive captures from 15:54 UTC, with 59 eligible and one hold. [Check the signed log](docs/PILOT.md) for capture and eligibility separately.
- [Dividend test](docs/RECEIPTS.md). The borrower retained $685.40 more in the test scenario, $264.89 from the vault and $420.51 from the price adjustment.
- [Earlier demonstrations and engineering notes](EVIDENCE.md) include the [88-second captioned walkthrough](https://splitproof.cc/pool-replay.mp4) of a different quote. Use the table above for the current stress test.

Built for Stellar Hacks Full Orbit, December 2026. [Web app](web/) · [SDK](sdk/) · [Contracts](contracts/) · [Apache 2.0](LICENSE) · [Vendored Blend code, MIT](vendor/BLEND-LICENSE). Market data belongs to the sources named in the fixtures.
