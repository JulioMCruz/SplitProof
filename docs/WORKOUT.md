# If C stops signing

[Compare the testnet closures](https://splitproof.cc/#workout) · [24 receipts](../web/public/workout.json) · [Contract](../contracts/funded-depth/src/recovery.rs) · [Evidence checks](../web/src/workout-check.ts)

**A buyer who needs the entire lot can secure its quantity and price upfront.** A buyer who can wait may get a cheaper price, or no fill if another buyer wins. On the same synthetic shock both trades lose money at the observed fill. SplitProof makes that tradeoff visible before a risk desk asks a buyer to commit.

From a checkout with Node 24+, run `node verify.mjs --workout`. It verifies the published WASM and signed envelopes, consent, block heights, transfers, debt shares, fill amount and replay rejection. It also checks the testnet result hashes against Horizon. Add `--offline` to use saved evidence only with dependencies installed or cached. No wallet, secrets or server needed.

## What is matched

Two instances use the same five temporary keys, the same Blend v2 WASM, the same initial 200 tUSD liquidity, the same reserve factors and the same 1.00 to 0.40 tUSD test shock. Both apply a 45% cut to joint sale proceeds for admission using the recorded three-position book. This is a separate event from the subsequent price shock. The 60 tUSD exercise starts as in [the shared bid test](FUNDED.md). B draws 42.75 and repays. Its 50 allocation cannot be reused. C then borrows 8.55 against 20 tLOT in each pool. There is no principal outstanding for B during either settlement.

| Quantity | Precommitted sale | Direct Blend auction |
|---|---:|---:|
| Amount held after C draws | 10 tUSD | 0 tUSD |
| C’s initial draw | 8.55 | 8.55 |
| Trigger | Fixed maturity without repayment | Liquidatable after test shock |
| Buyer spends | 10 | 8.5500011 |
| Buyer receives | 20 tLOT | 16.1 tLOT |
| Cost per unit | 0.5000000 | 0.5310560 |
| Draw to closure | 70 s | 880 s |
| Remaining pool debt shares | 0 | 0 |

The two pools run sequentially, so use elapsed times per position. The direct buyer gets the full 60 back at C’s draw. The committed buyer gets 50 back then, leaving 10 in escrow for 70 seconds. Setup cash is shared by the test harness for comparability. A direct buyer normally does not need to post that earlier cash. Draw-to-close includes deliberately scheduled waiting, not network latency.

## How C consents and how C can exit

1. The maker commits to one mode with `offer_c`. The borrower must sign the same mode, a maturity 6 to 30 ledgers ahead, the exact price and the book in [take_c](https://stellar.expert/explorer/testnet/tx/3ccf3543ba9206c8e9189b2a4e7d8e120aac0ded9e258f8d5576c168ddade0de). A different price or mode fails. The contract, not C, owns the opt-in position in Blend. C receives the loan. Existing externally owned positions cannot be forced into this path.
2. Before maturity C can repay with `cure`. C gets the collateral and the maker gets the reserved price back. This path is tested locally in Rust. Both early settlement calls and duplicate claims are rejected on testnet.
3. The committed maturity was ledger 6,558,112. An independent **key** paid for [resolve at 6,558,113](https://stellar.expert/explorer/testnet/tx/3b1ae596e1fb43aa4caf77f113cfa433c9fe57034391d7d40a164ce931309e3a). The operation has no Soroban authorization entries. C did not sign again. The contract sent 10 to Blend, repaid 8.5500002, returned the 1.4499998 surplus to C and delivered 20 tLOT to the maker atomically. No debt shares remained. The prior [voluntary settlement](FUNDED.md) has different terms.
4. In the control, C owns the position. The keeper [started a real Blend liquidation](https://stellar.expert/explorer/testnet/tx/80d492712be941809293025e15fe8ad0c4dcbcd21e2f7427f1347410551c6a47). The [runner](../web/recovery.mjs) waits for at least 80% of the lot, tick 160, before submitting the [buyer fill](https://stellar.expert/explorer/testnet/tx/4a103305fe048e53e6874b493b33c296e59e5665a3d6592713951b04828d61a1). Inclusion was tick 161, 810 seconds after opening. The buyer pays the full debt and the residual 3.9 tLOT remains with C as collateral. The test covers ticks 1 through 200 to avoid comparing a discounted debt transfer to a fully paid loan.

## The buyer's decision

At a common assumed resale mark, compare **quantity × mark − cash spent − extra costs**. Include the choice to pass at zero. All cash and token accounting is in integer seven-decimal units. Per-token break-even rounds up. The screen rounds display amounts. The [model](../web/src/buyer-cost.ts) accepts independent total costs for fees, the opportunity cost of cash and execution. The default is zero. Testnet network fees are excluded.

At the 0.40 shock mark the committed position loses 2.0000000 tUSD and the buyer in the recorded auction loses 2.1100011 tUSD. Passing beats both. If the mark instead rebounds to 0.60, their results become +2.0000000 and +1.1099989 tUSD respectively. The commitment leads by 0.8900011 tUSD before costs. That is the maximum extra cost this buyer can bear in this scenario before losing the advantage.

The initial collateral and debt match. The quantities purchased differ. A per-unit advantage alone does not establish a better total return. There is no realized resale, no external buyer and no claim that the selected timing is optimal. The 0.60 rebound is a scenario. The synthetic 0.40 mark is the price at the shock.

The [200-point CSV](../web/public/blend-curve.csv) comes from 200 fresh executions of the pinned Blend pool binary in the local Soroban host. Each row carries tick, acquired amount, cash paid and outstanding debt shares in base units. The assumed clock advances five seconds per ledger. Without extra costs, the first cheaper auction unit is tick 172. At tick 200 the auction delivers the full 20 for 8.5500013, less than the committed 10 if nobody takes it earlier. A full run takes roughly two minutes locally. To regenerate after building the test dependencies with `make build`, use

```sh
cargo test --locked -p funded-depth --features recovery auction_reference -- --ignored --nocapture > /tmp/splitproof-curve.log
grep '^BLEND,' /tmp/splitproof-curve.log | cut -d, -f2- | diff - web/public/blend-curve.csv
```

## Scope and addresses

| Stellar testnet | Contract |
|---|---|
| Vault desk | `CDLIOV6JZKJF2Y5NEQCTXN6QH4CHNBIIGMFHHUZW3PQ22CLPMJXKPMLP` |
| Vault pool | `CBT5F7Q55BTB2NLQ34MFOQWE4YMBLZHF4CLWAUXLNUCND7XJ3DA34BSL` |
| Direct desk | `CAGI37GEBB2AEM4BK5IJJBOY6BXTWFNY3RXROVWJRL23AGX4KXOHZBNK` |
| Direct pool | `CDYXA5VC27N4QVLGWIAC65SHOMIWAXKN4U2O456KOVWP32T34R2WHQOH` |

One operator controlled the lender, B, C, buyer and keeper. Assets, the price move and the lending schedule are synthetic. The dedicated pool is frozen between calls. The keeper cannot set the price or recipient. Maturity, rather than a discretionary price call, triggers the pre-agreed sale. This is a fixed-term prototype with a deadline, not a production keeper guarantee. If nobody calls, settlement can be delayed. If debt outgrows the reserved amount the atomic close fails. Ledger retention and contract availability also matter. A curator can use the read-only screen without controlling a live pool. Actual enforcement requires participation at origination.

The recovery build is isolated behind the `recovery` feature. The earlier 23-transaction experiment uses the default feature set. Run `cargo test --locked -p funded-depth --features recovery` for the state transitions and selected local fills. Build with `stellar contract build --locked --package funded-depth --features recovery` and compare the output to `web/public/wasm/recovery.wasm`. To generate a fresh independent recording with live testnet dependencies and Friendbot, run `cd web && node recovery.mjs` after installing dependencies. Allow about 16 minutes. New addresses and timestamps will differ.
