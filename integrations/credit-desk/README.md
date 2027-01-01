# Integrate a Blend credit desk

## Advisory inbox

[Download a signed decision](https://splitproof.cc/#depth) and follow the [independent consumer instructions](../../docs/ADVISORY.md). With dependencies installed run `node accept.mjs receipt.json order.json reviewer.spki ./inbox example`. Preserve the inbox between calls. A desk should pin its own order and key separately and use a shared durable store across workers. Example verification needs no Stellar client. A live order requires a successful [direct RPC comparison](../../docs/DIRECT.md) before the consumer writes the inbox record. Run `node read-live.mjs` here after installing dependencies to inspect a fresh signed proposal against the pool and its oracle without using a wallet or a reviewer key. Optional output path must be a new file. A later ledger with changed data requires a fresh order.

## Funded ticket

A separate Node 24 application installs [SDK 0.11.0](https://splitproof.cc/sdk.html#credit-desk) and Stellar SDK 17.5.0. It has no dependency on dashboard source, browser storage or the issuer’s private key. The adapter is an optional Node entry point. Install the Stellar dependency explicitly when using it.

```sh
cd integrations/credit-desk
npm install --ignore-scripts
npm run demo
npm test
```

The demo downloads the [new loan archive](https://splitproof.cc/underwrite.json). The test reads its checked-in copy. The local order pins the expected borrower, lender, deployment, pool, asset, proposal digest and decimal amount. In your own desk, source this order independently from your approved request. Never derive your expectations from the response.

1. `inspectTestnet(ticket, order, termsXdr)` checks signatures and terms. An archived record always yields **INSPECTED_ONLY**. Seven rejected inputs cover a proposal alone, a review, a disguised review, an excess, a different borrower, public network and modified ceiling. No signing callback runs.
2. [Record a hypothetical decision](https://splitproof.cc/pools.html#proposal), then export the history, public JWK and checkpoint. Run `node index.mjs ../../web/public/underwrite.json decisions-3.json curator-public.json checkpoint-3.json` with your filenames. `SplitProof.verifyHistory(entries, trustedPublicKey, checkpoint)` recalculates limits and interest, checks both signers and verifies the chain. Retain trusted keys and the latest checkpoint separately. A replacement history with its own key proves nothing about the original operator.
3. For a **new funded Stellar testnet order only**, [the test harness](../../web/bids.mjs) invokes `executeTestnet(ticket, order, signTransaction)`. This checks the network, supported contracts, current terms, expiry, simulated payout and authorization tree before asking the borrower to return the signed Stellar transaction. The test signer is in memory. Keep a real wallet separate, review the transaction and reconcile an uncertain submission by hash before retrying. Simulation cannot guarantee settlement.

## Verify the funded run

Run `node verify.mjs` from the repository root for the new 12-transaction market, the auction comparison and earlier loan archives. The consumer pins the order from this third market. Only the new underwriting build can be executed by the current adapter.

From the repository root, use Node 24.

```sh
cd web
npm ci
npm run verify:ticket -- --underwrite --offline
npm run verify:ticket -- --underwrite
```

The second command with verification checks Horizon. The [contract tests](../../contracts/committed/tests/ticket.rs) admit a genuine issuer signature with two signed witness records from the original run. The recorded market used SDK 0.10.0. Only one test wallet callback was invoked for the [exact draw](https://stellar.expert/explorer/testnet/tx/326a536710c5f7ebb4edd577eebbf10285705da60762145d3c61655b1cf0acc8). The harness also submitted the two negative attempts directly to Soroban. This callback count is a local assertion. See [the policy comparison](../../docs/UNDERWRITE.md) for the two on-chain admission checks.

A fresh deployment requires Friendbot, the matching testnet issuer and access to dispatch both witness jobs. In web, run `npm run build`, then `npm install --no-save --package-lock=false ./dist/sdk/v0.11.0/splitproof-sdk-0.11.0.tgz` and `npm run demo:ticket-sdk`. Keep new orders and receipts separate from both published fixtures.

## What this pilot establishes

A desk can reconcile signed limits without adopting the dashboard. The original borrower and market are read-only mainnet data. The enforcement example uses separate synthetic accounts and tUSD. No third-party operator has adopted the integration. The two witness keys have one administrator. A compromised issuer could sign a bad ceiling. Keep independent policy checks and lender admission, halt admissions on compromise and rotate trusted keys before another deployment. No mainnet execution is supported.
