# When a signed loan is too large

A Blend curator can use the mainnet reader to challenge a request before it reaches a lender. A desk can verify the history and reproduce the recommendation without the signing key. Only our managed testnet pool enforces the policy. Neither a signed review nor a historical quote reserves liquidity on mainnet.

[Verify in the browser](https://splitproof.cc/pools.html#ticket) · [12 signed calls](../web/public/underwrite.json) · [Code](../contracts/committed/src/underwrite.rs) · [Consumer](../integrations/credit-desk) · [WASM](../web/public/wasm/underwrite.wasm)

## One command

From the repository root with Node 24+ and npm:

```sh
node verify.mjs
```

The verifier reads public data. It cannot send a transaction. If the Stellar dependency is missing it installs the locked production dependencies in a temporary directory with lifecycle scripts disabled. It does not replace an existing node_modules directory. A failure exits nonzero. Check the last completed step before retrying. If Horizon or the RPC is unavailable, the live check remains incomplete.

- A local replay compares the included WASM hashes with the verifier pins. It reconstructs the XDR book from the signed observation and checks the contract test fixture. It checks the issuer, two witness signatures and transaction envelopes for all three loan markets. Older markets retain their original binaries and their two sets of 11 receipts.
- A temporary curator key signs a sample decision. The verifier rejects a changed reason and a missing record. This is a local self-test. To verify your own records use [the external consumer](../integrations/credit-desk).
- The command also replays the matched liquidation study. Two loans totaled 7 tUSD before the cap and 4.1868540 after it. The capped pool issued 40.19% less credit. Debt transferred to the backstop went from 2.2050004 to zero in this controlled scenario. This is a transfer of debt, not a realized dollar loss. [Change recovery and interest assumptions](https://splitproof.cc/auctions.html#cost).
- The online phase checks ledger inclusion, results and transfers for the new loan (12 transactions) and both liquidation pools (22 transactions). Expect **34/34**. `node verify.mjs --offline` checks the saved records only, using installed or cached dependencies. Local signatures alone cannot establish settlement or establish that an archive is current.

## A valid mandate, two decisions

We used the same issuer signature, lender, synthetic borrower, funded terms and 1.9823040 tUSD mandate. Only the lender’s stress level changed. The 38.01% test is a separate counterfactual. It is not a claim about a price move between ledgers.

| Testnet ledger | Stress | Account room | Group room | Per-lot funding limit | Outcome |
|---|---:|---:|---:|---:|---|
| [6,548,994](https://stellar.expert/explorer/testnet/tx/7dbb639703cdd9fbe16e92fbfd28b5a57e934b799d72c9c4c66ad5039a2caa17) | 38.01% | 1.9804866 | 9.4400068 | 2.0934270 | Declined by 0.0018174 |
| [6,548,995](https://stellar.expert/explorer/testnet/tx/24ffb0be3feed9699ead246501cd00c4584171f2641f99a3bfe104d0ca4ec797) | 38.00% | 1.9823040 | 9.5256660 | 2.0934270 | Admitted |

A refusal returns `accepted=false` without storing a ticket. It does not cancel the underlying signed mandate. The lender can retry under the published floor while the order is still valid. An invalid signature, altered book or weaker scenario aborts. After admission, asking for an extra unit returned −1. [Drawing exactly the ceiling](https://stellar.expert/explorer/testnet/tx/326a536710c5f7ebb4edd577eebbf10285705da60762145d3c61655b1cf0acc8) paid once through SDK 0.10.0. Reuse returned −2. A partial payment also consumes the entire mandate. Repayment and release are separate transactions.

## What the contract knows

1. [MarketBook](../web/src/underwrite.ts) encodes the pool, source ledger, account identities, XLM quantities, outstanding debt, separate quotes, joint quote, oracle prices and reserve factors. The contract checks its SHA-256 XDR digest against a constant. No proposed amount or derived limit is part of this input. The first recorded account maps to the first test borrower by policy. The lender chooses the scenario by accepting this WASM.
2. The contract applies the shock in basis points with integer floors matching [poolRequests](../sdk/src/pool-exposure.ts). It takes the smaller of the reserve-adjusted valuation (capped at 70%) and the quoted exit after 5% slippage and a 90% advance rate. It subtracts debt per account and for the group. A deficit anywhere stops new credit.
3. Two signed witnesses certify the escrow terms. The contract recomputes the bid capacity, halves it for two lots, reserves one unit for debt rounding and caps each lot at 3.5 tUSD. The final ceiling is the minimum of this funding limit, individual room and shared room. `admit` enforces a stress floor of 3,800 basis points. A separate read-only `preview` can show less conservative scenarios without authorizing them.
4. The existing issuer signature binds the proposal hash, terms and requested maximum. The lender authorizes the actual call including stress. The user must still authorize the draw. The contract enforces an independent economic bound even for a valid issuer signature. It does not parse the signed JSON or obtain a fresh mainnet price.

## Trust and deployment

Raw observation values are fixed at Blend Fixed v2.1 ledger 66,293,714. A new sample requires a new reviewed deployment. Testnet tokens model the numerical limit and have no mainnet redemption. Both witness jobs share a repository administrator. If the issuer or witnesses are compromised, stop admissions and rotate the affected trust roots. A forged recommendation could still be below the independent ceiling. A mainnet operator would need a fresh authenticated source, independent custody and explicit control of the lending route. The reader cannot intercept a direct draw on another pool.

Run `make build` then `cargo test --locked -p committed --features ticket` for contract tests. Build with `stellar contract build --locked --package committed --features ticket` and compare the result with [SHA256SUMS](../web/public/wasm/SHA256SUMS). The [fixture](../contracts/committed/tests/fixtures) contains public inputs and signatures only. See the [earlier markets](TICKETS.md) for the 11-call experiment shown in the pitch.
