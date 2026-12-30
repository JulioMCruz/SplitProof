# Refusing a loan before count expiry

[Interactive testnet replay](../web/history.html#early) · [Saved receipts](../web/src/early-run.json) · [Contract logic](../contracts/oracle/src/lib.rs) · [Local pool test](../contracts/demo-stage/tests/stage.rs)

## What changed

An hourly reporter can miss a scheduled update while the prior count still passes its six-hour age check. The new oracle lets the guardian enable a schedule per registry listing. The registry supplies the last confirmed ledger time. A signed price cannot advance that clock. There is no need for another keeper transaction to trigger a hold.

For a confirmation at time C, the next slot is the first UTC time strictly after C of the form offset + n × period. At slot + grace, the oracle reports **MissedReport (13)** if the confirmation is still missing. The SEP-40 price methods withhold the price. A later registry confirmation clears this condition, subject to every other oracle rule. A scheduled action can independently force Closing. A count older than the hard limit still reports StaleCount (9). All decisions use ledger time.

The new [listing script](../scripts/live.sh) enables a 3,600s period, 1,380s offset and 300s grace. Reports are due at :23 and holds begin at :28. A confirmation at :22 cannot substitute for the upcoming :23 slot. Existing deployments retain their existing code. The currently deployed QQQ listing uses age alone. The local [operator monitor](OPERATORS.md) and [quote widget](POOL-WIDGET.md) enforce the new deadline independently, including estimates opened just before :28. The monitor detects the hold at its next successful poll.

## Testnet, Dec 30, 2026

This synthetic 1-for-8 reverse split used two new Blend v2.1 pools and a new oracle on Stellar testnet. Both pools started with 10 test tokens and $4,000 in debt. The share price rose from $755.16 to $6,041.28, but the registry kept one share per token. The implied collateral was $60,412.80 instead of $7,551.60. The demonstration deliberately omitted the count report. The accelerated clock expects the next confirmation at +30 seconds with 5 seconds of grace and a hard age limit of 60 seconds.

| Receipt | UTC | Seconds since opening | Ledger |
|---|---|---:|---:|
| [upload](https://stellar.expert/explorer/testnet/tx/47edfeb339760bd30ca38c6d12f0fbbdca46f909b93ac9f6a6c9ed8e2dbd37e8) | 20:01:42 | -65 | 6527448 |
| [oracle_upload](https://stellar.expert/explorer/testnet/tx/fe902816033e1ae0256a0b4ee2506da471db01064622f80ac028b7d71c09fde3) | 20:01:47 | -60 | 6527449 |
| [stock](https://stellar.expert/explorer/testnet/tx/a0763e1ae0e55cb9d015a62ff0fbcef99e93310d71f5c8cf806a095d6a1edeb7) | 20:02:32 | -15 | 6527458 |
| [stage](https://stellar.expert/explorer/testnet/tx/806d9e052882e52e448a1ab5c4d388453f0e33cf0d051974c75555c07fbd04bf) | 20:02:37 | -10 | 6527459 |
| [admin](https://stellar.expert/explorer/testnet/tx/61b33e6cfae2eab400aa5b271db6f0be07b4b0ec9371675246b3b2cb7bd3b4d5) | 20:02:42 | -5 | 6527460 |
| [open](https://stellar.expert/explorer/testnet/tx/f3af241bc617207d8de80de6471254fcd0875b8209a4b5fa68bb321f90f1066c) | 20:02:47 | 0 | 6527461 |
| [arm_schedule](https://stellar.expert/explorer/testnet/tx/77af32fcaad5c42c39e8cc0863b1dea2d277861506dce001be72c1a7f82fe371) | 20:02:52 | 5 | 6527462 |
| [reverse_price](https://stellar.expert/explorer/testnet/tx/0d667329878dd22e868f9dcebc58562abbb0f2b27cc36dec74150a2d1f144545) | 20:02:57 | 10 | 6527463 |
| [overdue](https://stellar.expert/explorer/testnet/tx/5ab6a9e7087a20863de62946697c57c372ca7f4f898d385d0dbc7f8a4f4531e2) | 20:03:27 | 40 | 6527469 |
| [blocked](https://stellar.expert/explorer/testnet/tx/74fd94df851ca96237b3595e04e0426e91c9520ad560cf54c649f8b00769ae41) | 20:03:32 | 45 | 6527470 |
| [pay_back](https://stellar.expert/explorer/testnet/tx/2513d6213c64d2a1b07dae0166bcca6b28dd0c9e497e347bfa4dddbf1f8baa84) | 20:03:37 | 50 | 6527471 |

The +10s receipt shows that both pools still quoted the inflated value. The local boundary test verifies Open at +34s and MissedReport at +35s. The first on-chain status read at +40s showed 13. At +45s the control lent $20,000 and the protected pool refused. Repaying $100 at +50s left approximately $3,900 in the protected pool and $24,000 in the control. The [previous age-only test](MISSING-REPORT.md) observed refusal at +70s. These are two sampled request times, so their difference does not measure detection latency.

The run used eight additional storage extensions to prepay the testnet lifetime of the new WASMs within the per-operation fee ceiling. They are listed separately in the saved JSON. The 11 verified receipts cover uploads, setup, observations, borrowing and repayment. Oracle WASM SHA-256 `aea6afa8e52bdd3f583cd912664bfd810e8ca6b092e7b4c65a29487d5f71d7ec`. Demo stage SHA-256 `4ce45335d1dda70f93ca6915ff18cdeb6e335905b0d780df5169f597f7b9be1b`.

## More frequent price updates

[Two independent signed QQQ posts](../web/src/price-run.json) confirmed at 19:58:47 and 20:03:47 UTC, exactly 300 seconds apart. Signed price age at ledger close was 43s and 38s. An additional [price-only handler invocation](https://stellar.expert/explorer/testnet/tx/e37490d781df4a7c06d7fa169f28e350e8ba288eb12c3c4bc2f52baee52438b1) returned HTTP 200 after checking the QQQ timestamp advanced.

The [schedule](../vercel.json) retains the hourly full refresh at :23. During 13:00–20:59 UTC on weekdays the authenticated price-only route covers the other 19 three-minute slots per hour, starting at :02. This includes weekday holidays. These 152 price-only runs per weekday use testnet funds and never call the share reporter. The old five-minute cadence allowed no delivery margin against a strict 300-second expiry. A three-minute interval leaves 120 seconds for combined upstream age and publication delay in steady conditions. Delays, missing source quotes and RPC outages can still lead to a hold.

## Paired historical comparison

The [frequency replay](../web/src/cadence.ts) isolates sampling frequency by using the same [QQQ one-minute closes](QQQ-HISTORY.md) on both sides. At each scheduled tick it samples the close just available and waits a full minute before publishing. It never carries prices across session gaps. Of 780 observations, 621 remain after waiting for both policies to have an observation in each session. The multiplier was constant. This simulation omits vendor and spread differences.

| Simulated cadence | Mean absolute gap | P95 | Maximum | Minutes above 0.50% |
|---|---:|---:|---:|---:|
| Hourly | 0.1394% | 0.5107% | 0.7286% | 37 |
| Five minutes | 0.0393% | 0.1167% | 0.3291% | 0 |

The real pair validates timing only. The 41 out-of-band minutes from the **observed** feed over 780 minutes are a different comparison. Do not subtract the simulated result from that figure.

**Trade-off.** The schedule applied separately to the recorded confirmations would withhold 90 of 780 minutes. All 90 were inside the 0.50% band, during a gap in confirmations on December 28. This would leave 690/780 available. It does not detect inaccurate confirmations, a missing event before the deadline or a price-only deviation. A pause may also delay a liquidation. Run a shadow comparison before enabling it for a live pool.

## Reproduce

Use Node 22.18 or later in `web`. The checks do not require an AI provider.

```sh
npm ci
npm test
npm run cadence
npm run verify:early
node verify-prices.mjs
```

The last two checks need public testnet history. RPC transaction retention is limited. The frozen inputs, outcomes and local tests remain usable offline. To create a **new testnet run** from a configured checkout use `npm run demo:early`, then `npm run verify:early -- <path-to-new-recording>`. Testnet funding, network timing and existing Blend fixtures are required. From the project root, build the WASMs with `make build`, then use `cargo test --locked -p demo-stage --features missing-demo --test stage` for the local boundary controls.
