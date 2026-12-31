# SplitProof · Earlier trials and engineering notes

[Current demonstration and verification instructions](README.md) · [Adverse pool](docs/ADVERSE.md)

**Would you lend $35 against $50 of tokenized SPY?** On Stellar mainnet, the best native path we found for that sale quoted **4.81 USDC**. A lender relying on the displayed price would be counting on over $30 the route couldn't deliver.

SplitProof helps a Blend curator decide **whether to list a stock token and how much credit to test against it**. The curator can check Stellar markets today with a browser. On testnet, two Soroban contracts enforce the decision inside Blend. One checks what a token represents. The other limits what all borrowers together can draw against one exit.

[Check a live market](https://splitproof.cc/liquidity.html) · [Verify the pool limit](https://splitproof.cc/liquidity.html#policy) · [Try a stock split](https://splitproof.cc/?pitch=1) · [Watch 88 seconds with captions, no audio](https://splitproof.cc/pool-replay.mp4)

## What if the sale clears 6% lower?

A correct oracle price can still leave the pool short. A curator can [stress the same $4 loan](https://splitproof.cc/sdk.html#stress) on two signed SPY observations. At 6% slippage the first supports $4.0732558 and the second only $3.9900007. With the second quote, a 20% drop would leave $0.2269496 of the debt uncovered.

[Verify a third observation on Blend testnet](https://splitproof.cc/sdk.html#blend). We placed one request between the 5% and 6% limits. **Same wallet, same quote, same 3.9670780 tUSD request.** At 6% the pool refused it. At 5% it lent. A second borrower could not draw another dollar. The [SDK and contract](docs/ADVERSE.md) independently calculate both ceilings. This tests credit policy with synthetic assets. No sale occurred. The mainnet paths are indicative and can disappear.

## Integrate the SDK

[Try the SDK in your browser](https://splitproof.cc/sdk.html) · [Install and run an offline example](sdk/README.md) · [Standalone consumer](sdk/examples/curator.mjs)

A curator can check a hypothetical loan without a wallet. Run `npm install https://splitproof.cc/sdk/v0.2.0/splitproof-sdk-0.2.0.tgz` in an ES module project. Use Node 22.18+.

```js
import { SplitProof } from "@splitproof/sdk";

const check = await SplitProof.evaluate({
  asset: "SPY", collateralUSD: 50, requestedLoan: 1, existingDebt: 4
});
console.log(check.decision, check.reason, check.availableCredit);
```

The [SDK](sdk/) verifies the signed market observation and calculates a local advisory decision. [The application](web/) uses the same source. The [Soroban contracts](contracts/) enforce the separate testnet experiment. The SDK never submits a transaction.

## Before listing a reserve

A Blend pool chooses its oracle at creation. Checking the wrong asset or assuming that a token can be sold at its displayed price is a costly mistake to discover after launch.

1. **Check coverage.** We queried two Blend pools on Stellar mainnet. Their shared oracle priced XLM, USDC and EURC. Neither pool listed any of the 47 stock and fund tokens screened. The oracle returned no quote for any of them. That is a gap in these two pools. It does not establish borrower demand.
2. **Size the exit.** Pick a ticker and compare four sale sizes against native paths to Circle USDC. Download a signed report with the amount, route and observation time. A second developer can verify it from the terminal. This works without deploying a pool or connecting a wallet.
3. **Make the call.** In the SPY example, decline the $35 proposal. Even before liquidation costs, a $50 sale would cover just 14% of the loan at the observed quote. If the curator wants to test a smaller line, reproduce the $4 draw on testnet. No real SPY was sold.

[Reproduce the screen and verify a signed export](docs/EXIT-DEPTH.md) · [Check the on-chain reserves](https://splitproof.cc/operators.html#listing-evidence)

## Two ways a lender can lose money at the right share price

| Risk | What happened in unmodified Blend v2.1 on Stellar testnet | What SplitProof changed |
|---|---|---|
| The same liquidity backs multiple loans | In an earlier experiment a standard pool lent $35 against collateral with a $4.81 quoted exit. | A dedicated pool lent $4 to one wallet and refused another borrower's $1. **One $4.33 limit for the entire pool.** |
| A stock split changes the unit | Combining yesterday's price with eight times as many SanDisk shares made $7,193 look like $60,413. One pool lent another $20,000 and ended up $16,807 short. | A SEP-40 oracle withheld the price until the share count and price agreed. The second pool refused the $20,000. A smaller loan worked after recovery. |

**Why a second price feed can miss both.** Two feeds can agree perfectly on the price per share. Neither answer tells a lender how many shares a token now represents or how much a liquidator can recover in USDC. We replayed [85 announced corporate actions](contracts/oracle/tests/real_splits.rs). The oracle reopened 76 automatically, held nine for review and issued zero prices more than 5% off in that sample. It can miss an unannounced change.

## Verify the shared credit limit

Select **Verify 19 transactions** in the [recorded pool](https://splitproof.cc/liquidity.html#policy). In the earlier comparison below, a direct borrower could skip the extra check. The new testnet pool uses a contract as administrator. Direct, allowance and flash borrowing all failed before and after the draw. Both borrowers returned principal while credit was closed.

The administrator counts two of three distinct signing keys, rejects repeated votes and caps total debt at 90% of a signed $50 exit for 60 seconds, up to $35. The [verifier](web/src/policy-receipts.ts) checks the actual transfers, signatures, ledger results and deployed code. To repeat the checks with Node 24 and Rust, start at the repository root.

```sh
make check && make test
cd web
npm ci
npm test
npm run verify:policy
npm run verify:desk
```

[Policy and pilot budget](docs/POOL-POLICY.md) · [Administrator contract](contracts/pool-policy/src/lib.rs) · [Signed recording](web/public/pool-policy.json) · [CI](https://github.com/JulioMCruz/SplitProof/actions/workflows/test.yml)

**Limits.** Only the screening workflow works against current mainnet observations. Enforcement uses a new testnet pool with synthetic assets and a demo backstop. Its frozen status blocks new deposits. The two witnesses ran on one computer using the same sources. There are no independent operators or production customers yet.

**First pilot.** A curator screening a new stock reserve can test exit depth before choosing a debt ceiling. A single-symbol testnet purchase and fee simulation put the first 30 days at **14.77 USDC before unpriced items**. Mainnet data terms and operating costs remain open. [Reproduce the estimate](docs/POOL-POLICY.md#pilot-economics)

## Earlier comparison with a direct borrower

[Verify the $35 decision](https://splitproof.cc/liquidity.html#credit) · [Watch 89 seconds with captions, no audio](https://splitproof.cc/credit-replay.mp4) · [Screen 47 assets](https://splitproof.cc/liquidity.html#coverage) · [Try a stock split](https://splitproof.cc/?pitch=1) · [CI](https://github.com/JulioMCruz/SplitProof/actions/workflows/test.yml)

**Would you lend $35 against $50 of tokenized SPY?** On Dec 31, 2026 at 02:58:28 UTC the best native Stellar route we found quoted **4.81 USDC**. That would cover 13.75% of the requested loan before liquidation costs. We carried the signed quote into a real Blend v2.1 pool on **Stellar testnet** and deposited identical test collateral for two borrowers.

| Same pool, same 0.0681559 test SPY | Request | Decision | Evidence |
|---|---:|---|---|
| Direct borrower | $35 | Lent | [Blend transfer](https://stellar.expert/explorer/testnet/tx/11b9ab4a1f2e5d61c34fe6a6d6a308ebf8ef0a82c27e17ba4dfed9634c4dff1f) |
| SplitProof contract | $35 | Blocked before submission | [ExitLimit](https://stellar.expert/explorer/testnet/tx/f612efcf6794db3dff93d7c5b3a652aad767ed0785eace6088101e7370668fcf) |
| SplitProof contract | $4 | Lent | [Blend transfer](https://stellar.expert/explorer/testnet/tx/57a2bf18f5a3545a4fd4ceb2d6003370cf0a08bbfce672ab844f1f4b60de3be9) |
| Same position | Another $1 | Blocked on total debt | [ExitLimit](https://stellar.expert/explorer/testnet/tx/84101b10c947b657386176f6c3b8b09c756e1b35a207a01e2d28f623fa851879) |

A curator can test two independent risks before launching a Blend pool. **Can the collateral be sold?** Compare a reference bid with native USDC paths. **What does one token represent?** The Soroban SEP-40 oracle checks whether the share count and price agree through a corporate action. A second share price alone cannot answer either question.

**Verify in a minute.** Select **Verify 11 transactions** in the [recording](https://splitproof.cc/liquidity.html#credit), or run the commands below with Node 24. No wallet or private key is needed.

```sh
cd web
npm ci
npm run verify:exit
npm test
```

The [verifier](web/src/exit-receipts.ts) checks both signatures, the three contract hashes, equal deposits, amounts, ledger results and transfers. Use `npm run verify:exit -- --offline` to inspect the signed recording without checking ledger inclusion. From the repository root, `make check && make test` checks the contracts with Rust and the Stellar CLI.

**Earlier pool only.** The testnet contract caps its own debt at 90% of quoted proceeds for 60 seconds. After expiry, both borrowers returned principal. Interest dust remained. Direct Blend users keep their original limits. Mainnet supplies observations only. No sale, production borrower or customer adoption is claimed. [Read the policy and budget](docs/CREDIT.md) · [Inspect the signed run](web/public/exit-loan.json) · [Reproduce a fresh test](web/exit-loan.mjs).

## When a split inflates collateral

**A stock split made $7,193 of collateral look like $60,413.** A curator opening a Blend pool on Stellar chooses its oracle at creation. SplitProof is a Soroban SEP-40 oracle that checks how many shares a token represents before Blend lends against it.

[One transaction, two unmodified Blend v2.1 pools](https://stellar.expert/explorer/testnet/tx/539a3fbea251a5f3bbe9477fe3f1094d249c540c7e5c553a578ada8943be0322). Each borrower owed $4,000 against ten SanDisk test tokens. At the 8-for-1 split, one pool combined 80 shares with yesterday's $755.16 price and lent $20,000 more. That left $16,807 uncovered at the new $89.91 open. SplitProof withheld the price. Once the inputs aligned, the protected pool [still refused $20,000 and lent $500](https://stellar.expert/explorer/testnet/tx/112bb72b0363d33b5c24f5fe01bbe94b9747113043026aa69c530f598747aa1c). These are Stellar testnet decisions with test assets.

[![Two recorded loan decisions on Stellar testnet](docs/loan-decisions.png)](https://splitproof.cc/?pitch=1)

### Why a second feed can agree and still be wrong

Two sources can agree on the price of one **share**. The collateral is a **token** whose share count can change. SplitProof checks an announced change against the previous token value and the new per-share timestamp. A late price can inflate borrowing capacity. A late count can put a [healthy loan up for auction](https://stellar.expert/explorer/testnet/tx/1975d04fbf046535aa2141194415f3515c31d350648efefaeed56cdb9fbdbecc). A blanket pause also blocks a [legitimate liquidation after a 22% drop](https://stellar.expert/explorer/testnet/tx/a3c61a1e3aa64216f5a7a0bfa3c028378e28a12ab609b6ca3b9f488409316d3a).

[85 announced corporate actions replayed](contracts/oracle/tests/real_splits.rs) · **76** could reopen without approval · **9** required review · **0** issued prices more than 5% off in this sample. An unannounced action can still be missed. The reporter and the guardian remain trust assumptions.

### Before listing a new reserve

[Screen 47 Stellar assets](https://splitproof.cc/liquidity.html#coverage). Two pools shared one oracle. At the recorded scan it returned quotes for XLM, USDC and EURC. Neither pool listed any of the 47 stock and fund tokens. Their shared oracle returned #104 for each one. The [independent SPY consumer](https://splitproof.cc/liquidity.html#proof) on **testnet** rejected an expired observation and accepted an updated quote 25 seconds later. [Reproduce the checks](docs/EXIT-DEPTH.md).

### Can a Stellar pool lend against QQQ?

[Check Stellar mainnet](https://splitproof.cc/operators.html#listing-evidence). At ledger 66,277,747 a Blend pool could hold QQQ, but its only reserves were XLM, USDC and EURC. Its SEP-40 oracle priced all three and returned error #104 for QQQ. [Blend fixes the oracle at creation](https://docs.blend.capital/pool-creators/selecting-an-oracle). A curator considering a new pool can check coverage and stress-test the proposed collateral before launch. This check covers one pool. No production integration or customer is claimed.

### How large should a test loan be?

On Robinhood Chain, **292,289.19 USDG** was outstanding in a QQQ market on Morpho when [the share count changed](docs/QQQ-DEBT.md) on December 22. We reconstructed the balance from 607 on-chain events. This was a small adjustment (+0.1203%). It establishes real exposure to changing units, without implying losses. The [December 30 snapshot](web/src/qqq-book.json) contains ten loans with 252,456.93 USDG of debt. We used those external balances to size the test.

[Try the listing decision](https://splitproof.cc/operators.html?pitch=4#qqq). We mirrored one position in two new Stellar testnet pools. A 35,000 tUSD draw worked with a fresh price. With an expired price Blend [refused the draw](docs/QQQ-POOL.md), accepted repayment and lent again after a fresh post. Compare the manual refresh with the [independent feed run](docs/QQQ-DEBT.md#recovery). The next draw succeeded 30 seconds and 205 seconds after refusal, respectively. Both use test tokens. The [signed availability pilot](https://splitproof.cc/operators.html#pilot-panel) counts missed minutes against availability.

### Verify without a wallet

Use Node 24 in a clean clone. The first command replays both pools, signed reports and the historical debt archive offline after installation. The second also checks Stellar, the mainnet event history and the signed pilot.

```sh
cd web && npm ci && npm run judge -- --offline
npm run judge
```

[Oracle](contracts/oracle/src/lib.rs) · [Receipt verifier](web/src/qqq-receipts.ts) · [Market replay](web/verify-debt.mjs) · [Integration](docs/SPLITS.md#use-it-in-a-blend-pool) · [Read-only widget](docs/POOL-WIDGET.md) · [Reused Blend code](vendor/README.md) · [Limits](#limits)

Run `npm test && npm run build` in web and `make check && make test` at the root. `npm run dev` in web serves the replay. Vercel hosts the signed APIs. This is an unaudited prototype. No production loans.

## Further evidence and reporting limits

**Separate off-chain assessment.** Three [signed reports](https://splitproof.cc/qqq-cycle.json) use the same amounts with earlier prices. At 301 seconds the desk withheld capacity. A controlled refresh restored the estimate 19 seconds later. Run `npm run verify:cycle` for the original advisory evidence. The on-chain pool above is a separate run.

**What the public ledgers say.** The [issuer scheduled the 8-for-1 split](https://robinhoodchain.blockscout.com/tx/0x7c1b0cee7947ebd40e1f6d3d08b166c5420b022b0091dd34b4ca288c9d8d0f8f) on Robinhood Chain. At 14:30:14 UTC a [swap](https://robinhoodchain.blockscout.com/tx/0x14410916127bebbe19f4c674a7dcd0ee08f7c7c99f7e5a6d762892bf57aa1215) exchanged 142.893294 USDG for 0.199805367125040175 SNDK. The issuer resumed its feed at 15:03:50. On Stellar mainnet we verified a [prior SNDK/USDC trade](https://stellar.expert/explorer/public/tx/a35689083f08ac58d047a3d9d5b7b6258021e4b643953027cb779d26727c664a), the stock and USDC contracts and the deployed Blend v2.1 code. Two public Stellar nodes matched the saved entries.

**The same $20,000 loan on a Stellar mainnet snapshot.** In a [local execution of Blend](contracts/oracle/tests/mainnet_stock.rs), both pools started with $4,000 debt. When the count changed first the control lent another $20,000. SplitProof withheld the price. Using the swap as a hypothetical price input at +14 seconds, assuming USDG at par, it refused $20,000 and allowed $500. The modeled uncovered debt was **$16,848.42 vs $0**. The loan, timing of the price mismatch and balances are simulated. A single trade is never used to reopen a live pool. Run `cargo test --locked -p splitproof-oracle --test mainnet_stock -- --nocapture`.

**Recovering a missed confirmation.** [11 Stellar testnet receipts](web/src/recovery-run.json) show 47 assets and a test token reconfirmed in four batches in **37 seconds**, including [QQQ at +27s](https://stellar.expert/explorer/testnet/tx/9aa9d96b2a91244d674d02c652e86eb82e1d1630941f021abc467524fd0484cb). A repeat made zero writes. The reporter compares two advancing source blocks. A [Soroban contract](contracts/report-guard/src/lib.rs) checks the registry again in the same transaction. It cannot replace a newer confirmation, change a multiplier or cancel a pending split. This is a retry by the trusted reporter. If the source or reporter stays down, the hold remains.

**What would change for QQQ?** Applying a 37-second recovery to 780 historical market minutes reduced simulated unnecessary pauses from 90 to 1. The separate 41 price discrepancies above 0.50% remained. Run `cd web && npm ci && npm run verify:mainnet` to check public receipts and source blocks or `npm run replay:mainnet` to replay offline. [Methods, limits and reproduction](docs/MAINNET-RECOVERY.md).

**A missed report can stop a loan before expiry.** [11 Stellar testnet receipts](docs/EARLY.md) trace a synthetic 1-for-8 reverse split through two Blend v2.1 pools. A report due at +30s never arrived. After 5s of grace the new oracle withheld its price. At +45s the prior count still had 15s left. In [one transaction](https://stellar.expert/explorer/testnet/tx/74fd94df851ca96237b3595e04e0426e91c9520ad560cf54c649f8b00769ae41) the control lent $20,000 and SplitProof refused. [Repayment of $100](https://stellar.expert/explorer/testnet/tx/2513d6213c64d2a1b07dae0166bcca6b28dd0c9e497e347bfa4dddbf1f8baa84) worked at +50s. Run `cd web && npm ci && npm run verify:early`. The test clock is accelerated. A request before the missed deadline can still pass. New listings can require an hourly confirmation by :28 UTC. The existing QQQ oracle still uses a six-hour age check. The widget now holds early. On the 780 archived QQQ minutes, this would withhold 90 in-band minutes.

**Separate price and share-count updates.** [Two signed QQQ posts](web/history.html#cadence) landed exactly 300s apart on Stellar testnet. The current weekday schedule targets three-minute pricing with a strict five-minute cutoff. Price-only runs never renew the count. The following historical simulation compares the former five-minute schedule with hourly prices. On 621 paired minutes, simulating both schedules with identical QQQ closes and a one-minute publication lag cut mean absolute error from 0.139% to 0.039%. Gaps over 0.50% fell from 37 to zero in that simulation. The two live posts verify timing only. Run `npm run cadence` and `node verify-prices.mjs`.

**Historical validation, Dec 30.** [Replay QQQ](web/history.html) at 780 one-minute closes over 48 hours. We reconstructed quotes from 48 Stellar testnet count reports and 55 price posts. Against QQQ closes times Robinhood Chain shares per token, the current 6h count / 24h price limits kept inputs fresh 100% of the window. Mean absolute gap was 0.143%, peak 0.752%. 41 minutes exceeded a 0.50% tolerance. Cutting count age to 1h would pause 80 in-band minutes and catch none of those 41. Price lag matters even when every count matches. This measures historical inputs, not service uptime.

**What changes a curator's decision?** [575 hourly QQQ observations across 83 sessions](docs/QQQ-HISTORY.md) include two real share-count changes. In a simulated 24h reporting interruption around each, a 6h count limit blocked all 14 deviations over 0.05% with zero false pauses. A day-old count passed all 14. An eight-case alert comparison using Ollama and TypeSafe did no better than a simple rule. AI cannot authorize loans. Run `npm run history:qqq` in web for the offline metrics and download prices, timestamps and transaction IDs on the replay page.

**Age-only comparison without the new schedule.** [17 Stellar testnet receipts](docs/MISSING-REPORT.md) cover two controlled Blend comparisons. In a synthetic 1-for-8 reverse split, $7,551.60 looked like $60,412.80. We configured SplitProof's count expiry at 60 seconds instead of the control's day. At +70 seconds the [control lent $20,000 and SplitProof refused in one transaction](https://stellar.expert/explorer/testnet/tx/6ab536e6afe3c497cb1f28e08e71d75301be8177c3a120f2d6a9f22cbb09f25f). A $100 repayment still worked. The same bad loan can pass before expiry, as a [boundary test](contracts/demo-stage/tests/stage.rs) shows. With a fresh count and a genuine price decline in a separate replay, a 20% guard froze while SplitProof allowed the liquidation auction. Check `npm run verify:missing` or create new pools with `npm run demo:missing`. The QQQ testnet listing uses six hours, not this accelerated policy.

- **Check the limits.** In [294 simulated splits](docs/SPLITS.md#how-it-compares), a 20% pause let 22 wrong values through and blocked all five real-drop scenarios. SplitProof let through zero values more than 5% off, blocked zero crashes and needed a person in 36 cases. In a [local replay of 150 SanDisk trades](docs/SPLITS.md#the-day-it-really-happened), reopening was possible after 26 seconds. Live reporting can be slower.

- **What happens if the reporter is late?** [Two Blend pools on Stellar testnet](docs/LATE-REPORT.md) valued $7,192.80 at $899.10. Our local monitor flagged the mismatch at +56.7s. At [+125s the report paused SplitProof](https://stellar.expert/explorer/testnet/tx/0843cd048fd9316bde604154cf5c98280e7a667f9c4b2d34597c342a9d282117). At +130s the control lent $100 while SplitProof withheld the price. A scripted guardian confirmed the value at +190s. Both lent at +195s. We deliberately delayed both actions. The alert alone cannot stop a loan. Check all [14 receipts](web/src/late-run.json) and the three paired decisions with `npm run verify:late`. Repeat with `npm run demo:late`. [If no report arrives](contracts/oracle/tests/blend.rs), both can stay wrong.

- **For a holder.** [Your shares](https://splitproof.cc/shares.html#example) checks Stellar mainnet payments without signing. In the Dec 30 public BENJI example, 394 of 397 payments matched the fund’s rate, three needed review and no eligible night was missing. Inspect receipts or export a CSV. Stock counts and prices come from testnet. BENJI needs issuer approval before its vault can hold real shares.

## The same request, with and without it

These ran on Stellar testnet, with test tokens and the numbers of the real day. Every pool runs Blend's own code, and each request went to all of them:

| What happened | Without SplitProof | With SplitProof |
|---|---|---|
| **A split, and the share count changes first.** Two pools have the same loan of $4,000 on $7,193 of SanDisk, and somebody asks both for $20,000 more | The pool that multiplies [lends it](https://stellar.expert/explorer/testnet/tx/539a3fbea251a5f3bbe9477fe3f1094d249c540c7e5c553a578ada8943be0322), and ends **$16,807 short** | Refused, in the same transaction. Once the price is right, it [lends an ordinary $500](https://stellar.expert/explorer/testnet/tx/112bb72b0363d33b5c24f5fe01bbe94b9747113043026aa69c530f598747aa1c) |
| **The same split, and the price changes first.** The $7,193 of stock looks like $899, and somebody asks both pools to sell the loan | The healthy loan [goes up for sale](https://stellar.expert/explorer/testnet/tx/1975d04fbf046535aa2141194415f3515c31d350648efefaeed56cdb9fbdbecc) | Refused, in the same transaction. The loan [is healthy](https://stellar.expert/explorer/testnet/tx/6e5ebc638166d7e855842b00b65fc63676f812f3087fa3403f5d5c1ebc84304b), and stays open |
| **A real crash.** On July 14, 2026, IBM opened 22% lower, with no split. Two pools have the same loan of $1,900 | A pause at a 20% jump [leaves the pool with no price](https://stellar.expert/explorer/testnet/tx/a3c61a1e3aa64216f5a7a0bfa3c028378e28a12ab609b6ca3b9f488409316d3a), so nobody can liquidate. The real stock was not back within 20% until August 4 | For sale at once, in the same transaction |
| **A dividend.** On December 26, 2025, TECHX, a WisdomTree fund, lost 4.75% because its yearly dividend had left the price. $11,990 of a test fund, and a loan of $10,000 that is paid back | The healthy loan is sold, and the borrower [is left with $11,306.73](https://stellar.expert/explorer/testnet/tx/fc31e312d9f4940c982528712e5814677bf0a84c9b1b84b296fc4374e82013d7) | The healthy loan is not sold, and the borrower [is left with $11,992.13](https://stellar.expert/explorer/testnet/tx/a706f05b1ce3ee5ace9796aa9fb9153af00a634c809cb7d7d6a7e71b7f6011b1): **$685.40 more** |

The vault alone is not enough for the dividend. With the usual price, which does not wait for it, [the healthy loan is sold too](https://stellar.expert/explorer/testnet/tx/b415f34641b2eaee97199780bb249e505703782d7aabad0424f8e1187483cf54), and [$11,571.62](https://stellar.expert/explorer/testnet/tx/ac87d3b3b1d919a12c3294750fbd938920d1d4ddab77bfa7c26a803d9d0ee689) is left. Of the $685.40, the vault brings $264.89, and waiting for the right price the other $420.51.

**Try it,** with no wallet, no keys and no environment variables:

1. **[Open the page](https://splitproof.cc) and press "Run testnet loan".** You ask two new pools on testnet for the same loan, in about a minute. "What if the price changes first?" plays the opposite case, and the yellow button goes on with the crash and the dividend.
2. **Press "Check all 27 results".** It reads the recorded runs from Stellar again: what each pool answered, from the receipts, and what it has left.
3. **In a terminal,** `cd web && npm ci && npm run verify` checks those results, what both pools answered to each request, and the code they run. `make verify` also builds every contract here and compares the code. `make proof` runs the tests behind the amounts, and needs Rust.

## Tested on what really happened

| | Without it | With SplitProof |
|---|---|---|
| **[The day SanDisk split](docs/SPLITS.md#the-day-it-really-happened)**, with its 150 real trades around the split | The issuer started the price again by hand, **33 min 50 s** after the split | In a replay, anyone can start it **26 s** after the split |
| **[85 splits](contracts/oracle/tests/real_splits.rs)**, stock dividends and one spin-off that these stocks have had since 1970, each announced ahead | A simpler guard, a pause when the value jumps 20%, lets a value more than 5% off through in **5** | In **none**. After 76 of them anyone can start the price again, and after 9 the guardian does |
| **[184 dividends](contracts/oracle/tests/fund_days.rs)** of 12 WisdomTree funds since 2023 | The pool's insurance fund gets them. In 2025 that was $36,207 on $1,000,000, on average | The right value after **all 184**, with nobody's permission. The borrower keeps them |

**Other ways to do it.** [Kamino and Fluid](docs/DESIGN.md#who-else-does-this) stop the price around a split too, on other networks, and there, after a large change, an operator or a team starts it again. An oracle can also wait until two feeds agree on a price, which says that the price is right, and not how many shares a token stands for. SplitProof does the sum of both numbers in the contract, so anyone can start the price again, and it does the same sum for a dividend.

## Who can use it first

**Whoever opens a new Blend pool for those 47 tokens.** A pool can never change its oracle, so it has to be right about splits and dividends from the first day. `make pool` opens one on testnet with SplitProof as its oracle, takes a loan there and pays it back, and gives the command that looks after it. [The page](https://splitproof.cc) says what each token is worth to a pool, and what a loan of 70% on it comes to.

**It decides how much a pool can lend.** In [a test](contracts/oracle/tests/mainnet_stock.rs) with the real SanDisk token, on a local copy of the main network, 10 of them back a loan of $4,602. A pool that takes a token for one share, when it stands for eight, lends $575.

**External loan sizes.** [The December 30 snapshot](web/src/market-snapshot.json) covers $877,261 in borrowing against 12 of the 47 assets across 25 Morpho markets on Robinhood Chain.

**Funds come next, when their issuer agrees.** A fund like BENJI, which approves each holder, has to approve the vault as well. I wrote [the proposal for its issuer](docs/ISSUER.md) and simulated that approval on the main network, where it goes through.

**Useful today, for whoever holds these tokens.** The dividends that a pool has to understand already reach about a thousand accounts on Stellar. BENJI, Franklin Templeton's fund, pays them almost every night, in new shares, and a wallet shows each payment on its own. [Your shares](https://splitproof.cc/shares.html) takes the address of an account and gives a statement: what it held, bought, was paid and sold in each month. It checks every night against the rate the fund published, and says if one is missing. For stock tokens, it says how many shares they stand for and what they are worth, with the counts and prices of the testnet contracts. It reads the account on the main network, and asks for no signature. [See an example](https://splitproof.cc/shares.html#example).

Real-world assets on Stellar passed $6 billion on December 17, and the Stellar Development Foundation [says what comes next](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review): "a tokenized fund share posted as collateral". There is little of that so far. On October 16, RedStone counted [$4.2 million behind loans, out of $3.56 billion](https://www.redstone.finance/research/next-phase-rwa-stellar-2026/). Outside of pools it has started: Nonco used BENJI on Stellar as collateral for a derivatives trade, and [kept earning on it](https://stellar.org/case-studies/nonco).

## What it uses on Stellar

It is an answer to one of the ideas of the hackathon, "Put tokenized assets to work": a way to borrow against them.

| Piece | What for |
|---|---|
| **[Blend](https://www.blend.capital) v2.1** | The lending pool. Its code is not changed: the contract is byte for byte the one of an open pool on the main network |
| **SEP-40** | SplitProof answers like any Stellar price oracle, so a Blend pool only needs its address. It reads any SEP-40 feed that quotes one share |
| **[Reflector](https://reflector.network)** | The price of the dollar in the testnet pool that lends on stocks |
| **x402** | How the prices of 40 of the stocks are bought, one request at a time, with USDC on Stellar testnet |
| **The 47 stock and fund tokens** | What a pool lends on. They are classic Stellar assets, so a contract holds them like any other |

## What a dividend changes for the borrower and the lender

| What happens to the shares | Blend alone | Blend with SplitProof | Live on testnet |
|---|---|---|---|
| **A fund pays a dividend and its value falls.** $1,000,000 of TECHX, with a loan of $834,000 | The loan is liquidated. The borrower ends with **$946,771** | The loan stays open. The borrower ends with **$998,917**, after interest | A day like that with $11,990 of a test fund. Blend alone [puts the healthy loan up for sale](https://stellar.expert/explorer/testnet/tx/18e18261bbad6e2a6e3443b3c409164a223ffdc379818d32b7e322e9b2ff2a28), and [$11,306.73](https://stellar.expert/explorer/testnet/tx/fc31e312d9f4940c982528712e5814677bf0a84c9b1b84b296fc4374e82013d7) is left. With SplitProof [the same attempt is refused](https://stellar.expert/explorer/testnet/tx/e2b2f018e01d67b578a4c8b7ae1679392f3c7e270119c2b9838287ee8ab5e7fe), and [$11,992.13](https://stellar.expert/explorer/testnet/tx/a706f05b1ce3ee5ace9796aa9fb9153af00a634c809cb7d7d6a7e71b7f6011b1) is left |
| **A money fund pays almost every night.** $1,000,000 of BENJI, 359 payments in a year, with a loan open for 365 days | **$36,785** goes to the insurance fund | The borrower keeps it | One night: [1,000,000 shares](https://stellar.expert/explorer/testnet/tx/a3a2c6c66d2339997e953f0a6efe1c79970c3968cf04813215594c2c548485c5) come back, or [1,000,113.30](https://stellar.expert/explorer/testnet/tx/28a9a9a6349ea281d1cf87f4b44fe3ca9e6a44a7838fe0b8f15059abd333a5ce) |
| **A fund really loses 3%,** with $1,000,000 in the pool and a loan of $840,000 | Liquidated. The lender is paid in full | Liquidated just as fast. The lender is paid in full | A smaller loan, liquidated [in Blend alone](https://stellar.expert/explorer/testnet/tx/19002531affc9242ab72ee02df1c4fb94bdcaf56bc86c76ecaa41e80ac99db44) and [with SplitProof](https://stellar.expert/explorer/testnet/tx/12ade24477984a4e85e6502d19569d05dc3c49da84f2b88796b10625298cc1e4). Of $10,700, the lender got back [$10,700.04](https://stellar.expert/explorer/testnet/tx/69b9afa26208a5e504586e56fc912fe4559c877eb8e09019764104617a95b116) and [$10,700.04](https://stellar.expert/explorer/testnet/tx/286640332809260eb6b70115e109d1a4707e93a2c3827c9e2faa802be5f83aee) |

The two columns in the middle come from tests that run Blend's own pool contract, and `make proof` prints them to the cent. The dividends in them are real: BENJI's are the [359 payments](contracts/oracle/tests/data/benji-year.txt) of a year on Stellar's main network, and TECHX follows [its published calendar](https://www.wisdomtree.com/-/media/us-media-files/documents/resource-library/fund-reports-schedules/schedule/distribution-schedule-2025---digital-funds.pdf). In Blend, anybody can call `gulp`, which sends the tokens that a pool holds beyond its books to its insurance fund. That is where a dividend goes.

- **With the vault alone,** the first loan of the table is sold before the dividend is paid. The borrower ends with $974,130, and a liquidator earns $25,714. [The same happens on testnet](docs/RECEIPTS.md#the-vault-alone).
- **The size of the loan matters.** Below about $814,000 the first loan is not liquidated in Blend alone, and only the dividend is lost.
- **A real crash on the day of a dividend has to wait too.** A loan of 70% stays covered through a real fall of 25%, [in the tests](docs/INTEGRATION.md#a-crash-on-the-day-of-a-dividend). It ran on testnet with a loan of 70% and [a real fall of 20%](https://stellar.expert/explorer/testnet/tx/eae241a24f8e5c8b1ea59614847974e374c5fa49009a51e343e3280fc0256c7a): no price until [the guardian opened it](https://stellar.expert/explorer/testnet/tx/1be3edab25690e0ab6045239f353113581dafa9224ab9d30fe10696cbc366f19), then [the loan was sold](https://stellar.expert/explorer/testnet/tx/b3bcec1eddbcca6e6f88eaa8079fb88d5942e7403889df6514cab62f0d714db4), and the lender got back [$10,700.03](https://stellar.expert/explorer/testnet/tx/04bc97230be046e382872723d28dd743b2034ab10d970733d39e2cc2932234fa) of $10,700.

The runs on testnet use smaller amounts and test shares. Each of their transactions is listed in [docs/RECEIPTS.md](docs/RECEIPTS.md).

## Why I built it

Most lending in crypto was built for tokens whose price just goes up and down. Funds and stocks also pay dividends and split, and a contract that only looks at the price can close a healthy loan. They are already on Stellar, so I wanted to build the piece that understands them.

## How it works

```mermaid
flowchart LR
    issuer["The fund<br>pays 113 new shares"] --> vault["<b>Vault</b><br>1,000,113 shares<br>for 1,000,000 vault tokens"]
    you["You"] -->|"put in shares"| vault
    vault -->|"vault tokens"| pool["Blend v2.1 pool"]
    nav["Value of a share"] --> sp{{"<b>SplitProof</b><br>Do both numbers belong together?"}}
    vault -->|"shares per token"| sp
    sp -->|"yes: $1.000113"| pool
    sp -->|"no: no price"| pool
    pool -->|"dollars"| you

    classDef good fill:#fdda24,stroke:#0f0f0f,color:#0f0f0f
    class vault,sp good
```

### The parts

The yellow parts are the ones SplitProof adds in front of the pool. Its price feed is chosen once, when it is created, and nobody can change it later.

```mermaid
flowchart TB
    subgraph out["Outside of Stellar"]
        direction LR
        prices["Signed prices<br>of one share"]
        origin["Robinhood Chain<br>shares per stock token"]
        issuer["The fund's issuer<br>approves holders, pays dividends"]
    end

    subgraph stellar["On Stellar"]
        direction TB
        feed["<b>signed-feed</b><br>checks who signed"]
        reflector["Reflector<br>price of the dollar"]
        router["<b>feed-router</b><br>one feed for the pool"]
        registry["<b>share-registry</b><br>shares per stock token"]
        vault["<b>vault</b><br>holds the fund's shares<br>and their dividends"]
        oracle{{"<b>SplitProof</b><br>gives a price only when<br>both numbers belong together"}}
        pool["<b>Blend v2.1 pool</b><br>its code is not changed"]
    end

    people["Borrowers, lenders, liquidators"]

    prices -->|"anybody posts them"| feed
    origin -->|"reporters copy it"| registry
    issuer -->|"new shares"| vault
    feed --> router
    reflector --> router
    router -->|"value of a share"| oracle
    registry -->|"shares per token"| oracle
    vault -->|"shares per token"| oracle
    oracle -->|"price, or no price"| pool
    vault <-->|"vault tokens"| people
    people <-->|"collateral, loans"| pool

    classDef good fill:#fdda24,stroke:#0f0f0f,color:#0f0f0f
    class vault,oracle good
```

| Part | What it does | Who can move it |
|---|---|---|
| [`vault`](contracts/vault) | Keeps the shares of a fund and everything they pay | Nobody. It has no owner. The announcer can only give the size and the date of a large dividend, and correct them before that date |
| [`oracle`](contracts/oracle) | Compares the value of a share with the number of shares, and gives a price or none | Anybody can start the price again when the numbers fit. The guardian lists assets, and decides when they cannot tell |
| [`share-registry`](contracts/share-registry) | Keeps how many shares a stock token stands for | A fixed set of reporters, and enough of them have to agree |
| [`signed-feed`](contracts/signed-feed) and [`feed-router`](contracts/feed-router) | Bring the price of a share, and of the dollar | Anybody can post a price. It only counts with the publisher's signature |

### The vault

You deposit fund shares and receive vault tokens, which the pool takes as collateral. Dividends land in the vault, so each token comes to stand for more shares, and when you repay and withdraw you take your part of all of them. The vault has no owner and no upgrade function. Shares leave when somebody burns tokens, or when the fund's issuer takes them back.

A new depositor pays for the nights the fund still owes, so arriving a minute before a payment earns nothing. For a large dividend, an account called the announcer gives the date ahead of time, and the vault takes no deposits from then until a week after it. That account has no way to move shares.

### The oracle

When the value of a share falls, there are four cases:

| What happened | What the pool gets |
|---|---|
| A dividend was announced, and the new shares arrived | [The new value](https://stellar.expert/explorer/testnet/tx/34cf969792eebe62d0a507db5ba19ea795fbe49aeb06e326c8fef1df9cf5b9aa), counting the new shares. The loan is as safe as before |
| No dividend was announced | The lower value at once, so the pool [can liquidate](https://stellar.expert/explorer/testnet/tx/8e7df34e3e7f7d7c6d240d640e4b43d90cc53e1c2774dfba8c457eb0866f00db) |
| A dividend was announced, and the fall and the payment do not match | [No price](https://stellar.expert/explorer/testnet/tx/b4d7ce85b875b22528537430ef9ff3495f305135cc57ad1e7c4ba5fb10e92fc2) until they do. [Repaying](https://stellar.expert/explorer/testnet/tx/5d7b1dfba68cbc7f94027917e742fdf835d98e1f75f38670cd95ba8c33354ed1) still works |
| A dividend was announced, and the fund really crashes on the same day | No price until the dividend arrives and the guardian, the account that lists the fund, checks the new value. If it never arrives, the lower value counts after a week. The size of the loan has to cover that wait, and [this table](docs/INTEGRATION.md#a-crash-on-the-day-of-a-dividend) says how much each size covers |

In the test with 184 dividends, each announcement uses only what is known before the fall.

### Stocks

[docs/SPLITS.md](docs/SPLITS.md) has the story of the split, a comparison against six simpler rules over a grid of 294 splits (14 ratios, 7 moves of the stock and 3 orders of events), and [a testnet pool](https://stellar.expert/explorer/testnet/contract/CAJOBE4VPAX3XQRM43HT7M2C4DBVIQZI56JUNGJ2KS4OOP6MWIAK46SM) that lends on SanDisk at today's price.

The stocks on testnet run SplitProof as of commit `4354955`, before it learned about dividends, and the funds run today's code. `make verify` builds both and gets the hashes that testnet has.

## Running new testnet loans

**In the browser.** Open [the demo](https://splitproof.cc), choose why the share fell, and press the yellow button. It opens new Blend pools with the same loan in each, and then it waits for you. The split takes about a minute. A dividend takes a minute and a half with SplitProof, and "Run the whole day" waits about 20 minutes, until the sales in the other pools end.

```mermaid
sequenceDiagram
    actor you as You
    participant page as The page
    participant alone as Blend without it
    participant sp as Blend with SplitProof

    you->>page: It split, it really crashed, or it paid a dividend?
    you->>page: The yellow button
    page->>alone: A new pool and a loan
    page->>sp: A new pool and the same loan
    Note over alone,sp: One of the two numbers changes,<br>in one transaction for both
    page-->>you: It is your turn

    alt It split, 8 for 1
        you->>page: Ask for $20,000 more
        alone-->>you: Lent, on stock that is not there
        sp-->>you: Refused, there is no price yet
        Note over sp: The new price arrives,<br>and both numbers fit
        sp-->>you: An ordinary loan of $500 goes through
    else It really crashed
        you->>page: Sell both loans
        alone-->>you: Refused, a 20% pause took the price away
        sp-->>you: For sale at once
    else It paid a dividend
        you->>page: Sell all three loans
        alone-->>you: Sold, and the loan was healthy
        sp-->>you: Refused, there is no price yet
        Note over sp: The dividend arrives,<br>and both numbers fit
        sp-->>you: Every share comes home, and the dividend too
    end

    page-->>you: What is left in each, with a receipt for every step
    you->>page: Check all 27 results
    page-->>you: The recorded runs, read again from Stellar
```

With a dividend there is a third pool too, with the vault and the usual price. Under "Can my pool use this token?" the page says, for each of the 47 tokens, whether a pool can hold it on the main network, how many shares it stands for, what a pool would lend on it, and how old its price is. [The second page](https://splitproof.cc/splits.html) goes through a split step by step.

**A pool of your own.** `make pool` opens a Blend pool on testnet with SplitProof as its only oracle. Then it asks that pool for a loan it gives and for one it refuses, and pays the first one back. It needs Node and the Stellar CLI, and makes its own test account. On December 30 it [opened](https://stellar.expert/explorer/testnet/tx/86982cc09561c19de4e78f199c2840209f3ae5ee8a95972c748a85203825770d) [this pool](https://stellar.expert/explorer/testnet/contract/CAFRZMYWSI2WYJOMXOCMLE2Q26AUMQ5UJZYEMCHLIEQIYSBTIHFHGM4R), which [lent $100](https://stellar.expert/explorer/testnet/tx/e8fff9019ec8519a1bfbc011a75a90e6e7d5aea6e54fcd45953a1e3e1331f12c), [refused $365 more](https://stellar.expert/explorer/testnet/tx/77f3664b2ead4e32e1a0ee92cde9ccc79c865c48770de5055ff3184fc691fdde) and [was paid back](https://stellar.expert/explorer/testnet/tx/4892cee74ccc5d03e0b4ef19828b6049288261192d0a2775f2518e87b2e57fe0). `npm run --prefix web keep -- ORACLE`, with the address it prints, is [the look it needs once an hour](docs/SPLITS.md#once-it-is-open).

**On your computer.** `make proof` needs Rust and no keys, and prints the amounts of the dividend table:

```text
Each fund starts with $1,000,000               Blend alone                                           Blend with SplitProof
BENJI, the 359 payments of a year              the borrower gets $0.00                               the borrower gets $36,784.83
A fund that pays once a month, one month       the borrower gets $0.00 of $2,988.38                  the borrower gets $2,988.38
TECHX, from its fall to its payment            the borrower has $946,771.46, a liquidator $5,408.34  the borrower has $998,917.38
TECHX, when the vault does not wait            vault alone: $974,130.19, a liquidator $25,714.31     the borrower has $998,917.38
12 funds, all 184 dividends since 2023         $36,206.67 a year to the insurance fund               theirs, and the right price after 184 of 184
A stress test: BENJI at $0.97                  the lender gets $1,000,263.11 of $1,000,000.00        the lender gets $1,000,263.11 of $1,000,000.00
TECHX really falls 20% more, loan of $700,000  $0.00 of debt not covered                             $0.00 not covered, dividend or not
TECHX really falls 20% more, loan of $850,000  $88,032.02 of debt not covered                        $51,165.91 not covered, or $90,191.06 with no dividend
Borrow against 10 real SNDK                    lends $575, one share a token                         lends $4,602, eight shares
Real SNDK splits 8 for 1                       the pool ends $16,807.24 short                        the pool ends $0.00 short
85 splits, stock dividends and a spin-off      price times shares is wrong in 82 of 85               0 wrong: 76 open alone, 9 wait
```

**From the terminal, on Stellar's networks.** With Node 22.18 or later, and no keys either:

```bash
cd web && npm ci

npm run dividend     # one night of BENJI, in both pools
npm run fund-day     # a fund falls 4.75%: a dividend, a crash, and a mismatch
npm run whole-day    # a dividend and a crash, three ways, until everybody is home. Takes 20 minutes
npm run issuer-day   # the issuer takes shares back and freezes the vault
npm run crash-day    # a real crash on the day of a dividend. Takes 20 minutes
npm run stocks       # the 47 stock and fund tokens on the main network, and who may hold them
npm run nights       # what BENJI paid each night of December, read from the main network
npm run statement -- G…   # what BENJI has paid one account, and the shares in its stock tokens
npm run market       # what is borrowed on Morpho against these same stocks
npm run approval     # the call a fund's issuer would sign, simulated with the real BENJI
npm run verify       # checks the contracts, balances and transactions recorded here
```

## What is real, and what is a stand-in

| Real | Stand-in |
|---|---|
| The pool contract of Blend v2.1, byte for byte what [an open pool](https://stellar.expert/explorer/public/contract/CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO) on the main network runs | The fund, tFUND. It has BENJI's switches: its issuer approves every holder and can take shares back |
| Circle's test dollars, bought on Stellar's own exchange | The value of a share, which the demo publishes |
| The rate BENJI paid on December 27, 2026, and last night's payment, read from the main network | Blend's insurance fund. A small contract counts what the pool sends it, so the demo holds no BLND |
| The value of TECHX before and after December 26, 2025, and its dividend | The dates. A night takes seconds |
| Every demo loan, on testnet | Franklin Templeton and WisdomTree have no part in this |

To open a pool of your own with it, follow [docs/INTEGRATION.md](docs/INTEGRATION.md).

## Limits

- **Testnet only, with no external audit.**
- **Some issuers decide.** The vault cannot hold a share of a fund like BENJI without its issuer's approval. The 47 stock and fund tokens do not need it today, though their issuer could change that. The proposal for BENJI's issuer has not been sent, and there is no vault on the main network yet.
- **Only dividends paid in new shares.** A fund that pays in dollars is out of scope.
- **A dividend above 0.1% has to be announced** before the fund counts its holders. If it was not, or it arrives more than a week late, somebody who deposits late can take a part of it, and the fall looks like a crash.
- **The announcer is trusted** to be right and on time. A wrong announcement leaves the pool without a price, and the vault without deposits, until a week after its date.
- **A real crash while a dividend is on its way** has to wait. If the dividend arrives, it explains only a part of the fall, and the guardian has to open the price again. If it does not arrive, the lower value counts a week after its date. No liquidation can start before that, so the size of the loan has to cover everything the value falls in that week. A loan of 70% is covered through a real fall of 25%, even without the dividend, and one of 85% through 10%. Past that, a part of the debt is not covered. On $1,000,000, with a loan of 85% and a real fall of 20%, that is $51,166, or $90,191 when the dividend never arrives. In Blend alone, which can sell at once, it is $88,032. [The table](docs/INTEGRATION.md#a-crash-on-the-day-of-a-dividend) has the rest.
- **Vault tokens move freely.** An account the issuer has not approved can hold them or win them in a liquidation, and has to be approved to take the shares out.
- **A split that nobody reports in time gives a wrong price.** [The table below](#around-a-split) says what a pool gets in each case.
- **The feed, the guardian and whoever reports share counts are trusted.** SplitProof compares numbers around a dividend or a split. The rest of the time it passes the feed's price on. On testnet, one key signs the prices of the stocks and one account reports the share counts.
- **The stock pool on testnet** reads its prices from PerkOS PriceFeed, a service I run whose code is not in this repository. Any SEP-40 feed that quotes one share can take its place, and the other demos do not use it.

### Around a split

| Around a split | What the pool gets | How often |
|---|---|---|
| **It was announced, and the numbers fit** | No price in between. Then anyone can open it again, with one transaction | **76 of the 85** splits, stock dividends and one spin-off these stocks have had since 1970 |
| **It was announced, and the numbers could mean two things.** After 5 for 4, the new price also fits the old count | No price until a person, the guardian, opens it. Paying back still works: on testnet, [paid back](https://stellar.expert/explorer/testnet/tx/ca0d8c62783dc11de043a9eb0e273c88e00a1746c65d0d8cb4a0c43e8282ac1d), [opened by the guardian](https://stellar.expert/explorer/testnet/tx/845f36023091bcbaf95a1b382d8343368130d0bad75e3b3df3d4f8f6b2474aa2), [lent again](https://stellar.expert/explorer/testnet/tx/a470b7de272752c0eb4c3dd7e6af182dec3e7e075335ff0db94f87eb04c86d2a) | The other **9** |
| **Nobody reported it in time** | **A wrong price**, taken for a real move: too low after a split, too high after a reverse one. Once it is reported the price stops, and the guardian checks it. [A test](contracts/oracle/tests/rules.rs) plays both | SanDisk's split was on Robinhood Chain 11 hours and 44 minutes ahead |


## Tests and code

```bash
make test    # needs Rust and stellar-cli 30
make check   # formatting and lints
make earlier # the code of the stocks on testnet, built again and compared
```

The vault's include random deposits, payments and withdrawals that never take from the others. The oracle's play the night, the dividend, the crash and the mismatch inside Blend's own contract, and a year of payments with the real BENJI.

| Folder | What it is |
|---|---|
| `contracts/vault` | The vault |
| `contracts/oracle` | SplitProof, the price oracle |
| `contracts/share-registry` | Share counts for stocks that cannot answer themselves |
| `contracts/signed-feed`, `contracts/feed-router` | A feed that anyone can update with signed prices, and several feeds behind one address |
| `contracts/*-stage`, `contracts/demo-*`, `contracts/share-token` | Stand-ins and setup for the demos |
| [`vendor`](vendor/README.md) | The pool contract of Blend v2.1, which is the v2.0.0 release deployed again |
| `web` | The page, and the commands above |
| `scripts` | Deploy everything to testnet, and open a pool |

[docs/DESIGN.md](docs/DESIGN.md) explains the rules one by one and the rest of the limits.

Built from scratch for Stellar Hacks: Full Orbit, December 2026.

## License

[Apache 2.0](LICENSE). Blend's contract in `vendor` is [MIT](vendor/BLEND-LICENSE). The market data in `contracts/oracle/tests/data` belongs to the sources named in each file.

This is an independent project, not affiliated with, sponsored or endorsed by the Stellar Development Foundation, Franklin Templeton, WisdomTree, Circle, Blend, SanDisk, Robinhood, Nonco or any other company named here. "Stellar" is a trademark of the Stellar Development Foundation.
