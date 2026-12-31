# SplitProof

**Two $4 loans pass separately. Would you approve both?** [Replay the signed SPY quotes](https://splitproof.cc/sdk.html#joint). Each borrower posts $50 in stock tokens. Doubling one Stellar bid suggests 9.6294464 USDC. Quoting the exact combined quantity returns just **5.0711850 USDC**, leaving $2.9288150 of debt uncovered even before slippage. Set loan B to the remaining $0.3358631 and check again.

The SDK compares two indicative mainnet quotes from the same second. The separate Blend testnet experiment below enforces a fixed pool limit using a different observation. No mainnet trade was executed.

SplitProof helps a **Blend pool curator** decide whether to list a stock token, how much debt the whole pool can carry and when to stop lending. It checks what a token represents and how much USDC a sale could return. Two borrowers cannot each claim the same exit.

[Verify the loan on Stellar testnet](https://splitproof.cc/sdk.html#blend) · [Check a live market](https://splitproof.cc/liquidity.html) · [Try the SDK](https://splitproof.cc/sdk.html#stress)

## The route stayed open. The decision changed.

[Reprice the same loan after 15, 30 or 60 seconds](https://splitproof.cc/sdk.html#window). We requested a Stellar Horizon sale quote for the same quantity of SPY every 15 seconds for 40 minutes. All 161 reads returned a route. At a 5% haircut, **5 of 40 decisions flipped in 30 seconds**. Two went from pass to reject, three the other way. The curator needs to recheck depth before lending even when a route still exists. These are indicative quotes for one deliberately borderline request, with no sale or claim of market-wide failure rates.

## One wallet, one quote, two decisions

Open the [testnet recording](https://splitproof.cc/sdk.html#blend) and select **Verify 19 transactions**. No wallet or setup. We took one signed mainnet quote on December 31 and chose a loan between two limits to test the boundary. The pool uses unmodified Blend v2.1 code and test assets.

| What we tried | What Blend did | Ledger receipt |
|---|---|---|
| Borrow 3.9670780 tUSD with a 6% worse exit | Refused. Limit 3.9460882 | [No debt created](https://stellar.expert/explorer/testnet/tx/a4b049b44e901324f84bad8dd350b699ba69652a53f06f1f09343321b50cc5ae) |
| Same loan, 5% worse exit | Lent. Limit 3.9880679 | [Transfer and lock](https://stellar.expert/explorer/testnet/tx/4a7c8d11a1e63814efc38ee64c7843d53e8bcfa54a664c1c812715a036693e42) |
| Another borrower asks for 1 tUSD | Refused. Combined debt exceeds the limit | [Shared limit](https://stellar.expert/explorer/testnet/tx/a26dc8c396d656c444f77d6d58a203b0c801a3976c7ebd5f87a240ed8ad3b822) |
| Reuse the quote after 69 seconds | Credit stopped. Repayment worked. A fresh quorum restored lending 25 seconds later | [Expired](https://stellar.expert/explorer/testnet/tx/16b99e636e4526fb9562a7e737f2b85e54815f573c1452f319cad2122dae6b4f) · [Recovery](https://stellar.expert/explorer/testnet/tx/fef0eefdfa35e2668f91346fea4022fe717d0016c34303bc4b7e300a17728af5) |

The [Soroban administrator](contracts/pool-policy/src/lib.rs) requires two distinct signatures, checks quote age and applies at least 5% slippage. Total debt cannot exceed the lower of 70% of collateral and 90% of stressed proceeds. Direct, allowance and flash borrowing failed before and after the loan. The SDK independently reproduced all four decisions. The [verifier](web/src/policy-receipts.ts) checks the deployed code, signatures, ledger results, transfers and pool status.

## Why screen a token you might decline?

Neither of the [two mainnet Blend pools we checked](https://splitproof.cc/operators.html#listing-evidence) listed any of the 47 stock and fund tokens screened. A curator evaluating a proposal can reject it with a dated quote, record the missing depth and repeat the check before creating a pool. For a $35 loan under the 5% stress above, the route would need to quote at least **40.9356726 USDC**. The observed route delivered an indicative quote of just 4.6644070. **Keep this reserve unlisted at that size.**

[Compare four sale sizes](https://splitproof.cc/liquidity.html), export a signed report or embed the [read-only SDK](sdk/README.md). A [separate snapshot](web/src/market-snapshot.json) found $877,261 borrowed against 12 of these assets on Robinhood Chain. That sizes the external use case. Demand on Stellar remains unproven.

## Reproduce it

Use Node 24 from the repository root. The first replay works offline after installation. The second checks Stellar testnet. Neither spends funds.

```sh
cd web
npm ci
npm run verify:policy -- --adverse --offline
npm run verify:policy -- --adverse
```

[Download the deployed WASM](https://splitproof.cc/wasm/pool-policy-adverse.wasm) · [SHA-256](https://splitproof.cc/wasm/SHA256SUMS) · [Rebuild instructions](docs/ADVERSE.md) · [CI](https://github.com/JulioMCruz/SplitProof/actions)

```text
efada24a592e72d7bc8bd44c28f604c9f141325dfd9aa7bb2ffa8d2bc9690659
```

## Limits and supporting evidence

The exit is a quote. No stock was sold. The test pool uses a demo backstop, two witness processes on one host and a publisher. Its default lock also restricts deposits. The SDK models delay, fees and USDC discounts locally. A missing route or expired observation returns HOLD. No production lending or customer adoption is claimed.

- [Stock splits](https://splitproof.cc/?pitch=1). If a share count changes before the price, the SEP-40 oracle withholds a valuation. Across [85 historical events](EVIDENCE.md#tested-on-what-really-happened), 76 reopened automatically and nine required review.
- [QQQ monitoring](https://splitproof.cc/operators.html#pilot-panel). After 83 missed minutes, the [signed checkpoint](https://splitproof.cc/observations/pilot-signed.json) shows 60 consecutive captures from 15:54 UTC, with 59 eligible and one hold. [Check the signed log](docs/PILOT.md) for capture and eligibility separately.
- [Dividend test](docs/RECEIPTS.md). The borrower retained $685.40 more in the test scenario, $264.89 from the vault and $420.51 from the price adjustment.
- [Earlier demonstrations and engineering notes](EVIDENCE.md) include the [88-second captioned walkthrough](https://splitproof.cc/pool-replay.mp4) of a different quote. Use the table above for the current stress test.

Built for Stellar Hacks Full Orbit, December 2026. [Web app](web/) · [SDK](sdk/) · [Contracts](contracts/) · [Apache 2.0](LICENSE) · [Vendored Blend code, MIT](vendor/BLEND-LICENSE). Market data belongs to the sources named in the fixtures.
