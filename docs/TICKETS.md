# From a signed credit screen to one testnet draw

[Verify on Stellar](https://splitproof.cc/pools.html#ticket) · [Testnet receipts](https://splitproof.cc/ticket.json) · [WASM](https://splitproof.cc/wasm/ticket.wasm) · [Decision history](https://splitproof.cc/pools.html#history)

A group can have ample room while a single account has very little. Apply a hypothetical 38% drop to the saved Blend Fixed v2.1 sample at mainnet ledger 66,293,714. Group room is 9.5256660 USDC and A's own room is 1.9823040. An application should be able to show what the lender authorized, what was actually paid and whether the same commitment could be spent again.

The experiment uses the same numerical ceiling with **different accounts and assets**. A new Stellar testnet contract manages a Blend pool, test collateral, test dollars and a 4.8969057 tUSD bid. No mainnet authority, wallet or live credit line is involved. This measures enforcement. It does not validate future prices or indicate demand.

## Current market

The [new underwriting build](UNDERWRITE.md) independently recomputes the ceiling. It uses a separate [12-transaction archive](https://splitproof.cc/underwrite.json). Both earlier 11-transaction archives and their original WASM remain available for verification.

## Installed SDK and second market

[Standalone app and reproduction steps](../integrations/credit-desk) · [Previous run · 11 receipts](https://splitproof.cc/credit-desk.json) · [SDK adapter](../sdk/examples/stellar-testnet.mjs)

[The current video](DEMO-VIDEO.md) follows a [third market with 12 receipts](UNDERWRITE.md). This section documents the earlier second run. Use `npm run verify:ticket -- --sdk` in web to check its receipts. Ledgers 6548602 through 6548604 show denial, payment and denial. The buyer recovered 4.8969057 tUSD after repayment of 1.9823041 tUSD. Both markets use the same contract build and different stage identities.

## Original market evidence

From the repository root with Node 24, run the first two checks offline after installing dependencies. The last command reads Stellar Horizon.

```sh
cd web
npm ci
npm run verify:ticket -- --offline
npm test
npm run verify:ticket
```

| Call | Requested tUSD | Transfer to borrower | Contract return |
| --- | ---: | ---: | --- |
| [One unit above](https://stellar.expert/explorer/testnet/tx/3d0d5fc68decdd7db107a4cdb0b7fbf60ef0c820bb71417b916cb845010ae9ba) | 1.9823041 | 0 | −1 |
| [At the signed limit](https://stellar.expert/explorer/testnet/tx/43777a93f1496f5088717af9b57aefdb90602edb50e571b9d8949105fc3e3f6d) | 1.9823040 | 1.9823040 | 19823040 |
| [Same ticket again](https://stellar.expert/explorer/testnet/tx/a92fa5b706e4955defb2cbcdac4f1dcc0665b41cd73dc858bdf80e74582148e8) | 1.9823040 | 0 | −2 |

All three are successful transactions. The first and last return denial codes with no token events. The middle call creates a real liability in the test pool. The [repayment](https://stellar.expert/explorer/testnet/tx/06fea5220ac359e5f80489f74a71ac955c6aafaaa870d6e60476906cc667e958) clears the loan. The last receipt returns the maker's deposit after expiry.

Offline verification checks signed transaction envelopes, exact method arguments, WASM hash, proposal and two witness signatures, reconstructed price inputs and recorded transfers. Live verification also checks inclusion, source, ledger, time and result commitment for every step against Horizon. Testnet retention and availability are outside our control.

## Trust and execution

1. Two [witness jobs](https://github.com/JulioMCruz/SplitProof/actions/runs/53066732762) check a funded order. They run under the same repository administrator. The lender authorizes the pair and the contract caps the shared exposure at 4.1868543 tUSD.
2. `GET /api/ticket?stage=<testnet contract ID>` only serves a qualifying, funded test stage during its admission window. It reads the terms via Stellar RPC, checks deployment hashes and recomputes the fixed stress case. It never accepts a proposed amount, digest or arbitrary signing payload. An expired stage does not issue fresh tickets.
3. The issuer signs a separate Ed25519 message. Concatenate UTF-8 `splitproof.cc/testnet/first/v1\n` (ending in one LF), the 32-byte SHA-256 digest of the certified terms ScVal XDR, the 32-byte SHA-256 digest of the canonical signed proposal and a 16-byte big-endian signed limit in seven-decimal units. The terms include the stage, pool, test assets, actors, budget, quantity and expiry. The first borrower is fixed by the domain. The public proposal remains advisory.
4. [The ticket build](../contracts/committed/src/ticket.rs) has no public `draw` entry point. The contract checks the network during construction, verifies the issuer against a pinned key and requires the lender to call `admit` once. Only the first borrower can call `execute`. A successful draw consumes the entire ticket even for a partial amount. A failed transfer rolls back consumption. A changed proposal returns −3 and changed terms or a closed admission window return −4. The deadline precedes expiry by ten ledgers in this short drill. A new stage is required for a new ticket. Testnet tokens and price inputs are synthetic.
5. The contract trusts the issuer for the model calculation and the lender for admission. It enforces the signed amount and bid constraints. It does not recompute routes or interpret JSON. The verifier independently rebuilds the recorded example. [Escrow logic](../contracts/committed/src/lib.rs) requires zero open loans before a refund. See `scoped_renewal_invalidates_quorum_and_retains_escrow_after_expiry` in [the integration tests](../contracts/committed/tests/market.rs).

The archived ticket.wasm predates independent underwriting. Use revision 8a55c3c to rebuild the historical binary. The current source, issuer and witness workflow target underwrite.wasm. See [current instructions](UNDERWRITE.md) before creating a new order.

## Curator workflow

In the [reader](https://splitproof.cc/pools.html#proposal), get a signed proposal. Accept the requested amount only if fully covered, reduce to any positive amount within the ceiling, or reject. Include a reason. The comparison shows gross interest forgone relative to the request over 30 days at the chosen APR. At 10% APR in the unstressed example the reduction of 1.1114589 USDC costs an estimated 0.0091352 USDC. The 0.0231217 tUSD figure in the auction study uses a different principal.

A non-exportable browser key signs the choice, reason, amounts, local time, sequence number, hash of the signed proposal and preceding record hash. IndexedDB persists the key and entries for that browser profile. The log refuses duplicate proposals and expired live decisions. Different requests can reuse the same historical example. Do not sum them as deployed capital. Example decisions are exercises.

Export the signed history, trusted public JWK and latest checkpoint. Keep the key and checkpoint independently. In the web directory, run this with the corresponding files.

```sh
node verify-decisions.mjs decisions-3.json curator-public.json checkpoint-3.json
```

The verifier checks issuer and curator signatures, the previous hash chain, amounts, interest and the retained checkpoint. A separately stored checkpoint is needed to detect a shortened chain. Browser storage can be cleared or replaced. Times are local assertions. Key possession does not establish the real identity of a curator. No decisions are uploaded or executed automatically.
