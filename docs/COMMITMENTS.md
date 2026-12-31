# Two borrowers, one funded bid

This is the original, immutable auction recording. [Source at the time of the four fills](https://github.com/JulioMCruz/SplitProof/blob/e6f8746ceb99fbdb963df605e0b1f1b334b1e8e9/contracts/committed/src/lib.rs). The [subsequent renewal trial](RENEWAL.md) fixes withdrawal at expiry for open loans in a separate deployment.

[Inspect the comparison](https://splitproof.cc/auctions.html#commitments) · [Download 22 transaction receipts](../web/public/commitments.json) · [Download the auction program](../web/public/wasm/committed.wasm)

## Follow the cash

All amounts except stock are tUSD. Open a principal, start or repayment for the Stellar testnet receipt. Time runs from the auction creation ledger close to the fill ledger close. Each row represents a separate Blend auction. The same two borrower keys sign their own loans in both pools.

| Account | Principal | Auction | Cash repaid | tSPY delivered | Buyer paid | Elapsed |
|---|---:|---|---:|---:|---:|---:|
| Standard A | [3.5000000](https://stellar.expert/explorer/testnet/tx/aa59d3696a286a50ce485e52e98353079f85cd291347f732930f577072b2e59e) | [Start](https://stellar.expert/explorer/testnet/tx/4dd6b85a7aae009560553710d7a0b6e0d2fbd53c4c7202bead943c0ea0145c73) | [2.3975004](https://stellar.expert/explorer/testnet/tx/830078b5eebb85da5268a693e652200039864a7c0abf46a105eb63a20f528798) | 0.0688494 | 2.4484528 | 1320 s |
| Standard B | [3.5000000](https://stellar.expert/explorer/testnet/tx/1a72fe4c2d9df29f27d727de73ad9e2a3163d175c9c7956b0ead2bbf67889af7) | [Start](https://stellar.expert/explorer/testnet/tx/2dadfe11b58a914e48244fd8221ed1b4dd62cdf2d6c2926039a238399be378a4) | [2.3975004](https://stellar.expert/explorer/testnet/tx/c370105476c74176f967b2f025207254ee253a787a03758416ad66d6b27b6f01) | 0.0688494 | 2.4484528 | 1320 s |
| SplitProof A | [2.0934270](https://stellar.expert/explorer/testnet/tx/72d4b0ed737296961cb505cb51363b3b54c66d34d928df0812bff72518a8c725) | [Start](https://stellar.expert/explorer/testnet/tx/68764649cc02c673425412d364a8136783beb0d857595d4326d879a3355ea6d5) | [2.0934272](https://stellar.expert/explorer/testnet/tx/471ccc5441b8fc40f889737c676e2b2edec6e952462cc8c1de331d394ebd96f3) | 0.0598989 | 2.1301512 | 875 s |
| SplitProof B | [2.0934270](https://stellar.expert/explorer/testnet/tx/196bff2bdcecfc6c880b7036cf79e59616794e14f14a788e0be52cf70374efef) | [Start](https://stellar.expert/explorer/testnet/tx/25a920434f0d0f70125efd44a7361d9f7d3644ee92a1558690ccf61051eb64c3) | [2.0934272](https://stellar.expert/explorer/testnet/tx/d782a3463e7e15a842480000ad6017f501bfb6e4aec49ee98136e0f3d4d573cc) | 0.0598989 | 2.1301512 | 875 s |

The standard pool transferred 2.2050004 tUSD in outstanding debt to the demo backstop. The limited pool transferred 0.0000000. The lender gave up 2.8131460 tUSD in initial lending. We value cumulative backstop shares at the final rate once. We do not sum cumulative balances or treat them as realized losses.

### How the order works

1. The same test lender supplies 200 tUSD to each pool. A distinct buyer receives 20 test dollars in each experiment. The buyer signs a deposit for 4.8969057 tUSD per pool, matching the [historical combined quote](JOINT.md) for 0.1376988 SPY. The order lasts 1,100 ledgers. No buyer can cancel it before both fills or expiry.
2. In the protected arm two witnesses check the locked balance, code and signed historical quote before signing the same XDR terms. The lender enrolls both public keys once. The contract verifies both signatures and binds the stage, pool, parties, assets, size, budget and expiry. No new draw or auction can start with 450 or fewer ledgers left.
3. Each account requests 3.50 against 0.0688494 tSPY. A 5% haircut followed by a 10% buffer leaves a 4.1868543 ceiling. Each borrower receives at most half the floor-rounded ceiling less a seven-decimal unit for debt rounding. The contract reads aggregate Blend debt and checks it again after the draw. This fixed split differs from the [earlier allocation](JOINT.md).
4. A synthetic feed marks each lot down from approximately 50 to 1.90. The lender opens two 100% liquidation auctions. For both pools a bot waits for projected proceeds to exceed the estimated cost by 1%. The actual transaction must at least break even before transaction costs. Delay can still leave bad debt.
5. Each fill uses 10 tUSD of freshly minted working capital for the liquidator. Blend receives the repayment and releases collateral. The buyer gets the actual stock and pays the pro rata amount from escrow in the same transaction. The unused working balance returns to the liquidator. Each payment reduces the remaining order. The buyer withdraws only the unspent amount. The contract rejects duplicate draws and fills.

### Trust boundaries

[North](https://github.com/JulioMCruz/SplitProof/actions/runs/53048576068/job/164265137686) and [South](https://github.com/JulioMCruz/SplitProof/actions/runs/53048576068/job/164265138083) ran on separate hosted GitHub Actions machines with different boot identifiers and ephemeral signing keys. One repository administrator controls the workflow. Both jobs share Stellar RPC infrastructure and a historical market observation. Job metadata is checked separately from the signatures. The lender chooses keys. The contract cannot attest to machine identity or independent organizations. The workflow logs may expire.

This is a testnet-only, two-slot benchmark with the vendored Blend pool, synthetic assets, a demo backstop and a controlled shock. All five account roles are automated by this project. Funds are committed for a finite time. In the original contract the buyer can reclaim unspent escrow at expiry even if loans remain outstanding. A production pool would need term matching or renewal and an explicit wind-down policy. Nothing here demonstrates a live buyer, production readiness or adoption.

## Reproduce

Use Node 24 in the repository root. The first command after installation replays the saved XDR, recomputes the two signatures, checks the bundled program digest and matches the signed reference quote. Online verification also checks Horizon transaction results, senders, invocations, code and ledger times. A testnet reset or expired contract can prevent online verification.

```sh
cd web
npm ci
npm run verify:bids -- --offline
npm run verify:bids
# Optional GitHub CLI check while public job logs are retained
npm run verify:bids -- --offline --jobs
npm run verify:incident
```

To generate new transactions, use Stellar CLI 30.1.0, an authenticated GitHub CLI with permission to dispatch the [witness workflow](../.github/workflows/witness.yml) and the deployed testnet dependencies in [testnet.json](../deployments/testnet.json). Run `npm run demo:bids` in web. A fork must change the repository name in the runner and job verifier. The runner uses Friendbot and fresh disposable keys. Keep it running through both auctions, roughly 25 minutes. The raw and compact files go to the local target directory. Run `npm run verify:bids -- ../target/bids-TIMESTAMP-receipts.json` before publishing any new recording. The runner pins the original auction WASM. To rebuild it use the linked Git revision. Current source builds the renewal contract. Local contract tests run with `make build && cargo test --locked -p committed` from the repository root.

## Historical comparison

[Blockaid](https://blockaid.io/blog/73-quarantined-how-blockaid-and-stellar-validators-contained-a-10m-price-manipulation-attack) and [BlockSec](https://blocksec.com/blog/yieldblox-dao-incident-on-stellar-oracle-misconfiguration-enabled-a-10m-drain) describe the YieldBlox oracle incident. We matched four mainnet asset transfers, including the first 1,000,196.7040837 USDC loan and a separate XLM loan. The [archive](../web/public/yieldblox.json) covers January 23 through February 21 UTC, before the event. The 5,539 direct trades total 43,144.5721633 USDC. The first loan was 23.18 times that volume.

The minimum gross bid for the USDC amount alone is 1,169,820.7065308 USDC, obtained by inverting each floor with ceiling division. This is a hypothetical necessary condition. Turnover tells us neither the depth at that instant nor the capacity of indirect routes. The missing verified bid in this archive triggers a retrospective hold. We make no claim that an executable order was absent at the time or that SplitProof would have stopped the incident.
