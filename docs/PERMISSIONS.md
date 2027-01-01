# Who controls a Blend pool?

Use [the permissions matrix](https://splitproof.cc/pools.html#control) to find who would have to authorize an integration. A signed credit recommendation alone cannot constrain a direct loan. All four pools remain read-only for SplitProof.

## Mainnet at ledger 66,295,880

| Pool | Status | Recorded administrator | What to verify before any integration |
| --- | --- | --- | --- |
| Blend Fixed v2.1 | 0 | Status controller | Check for a supported migration path. Transferring controller ownership leaves the same contract in place. |
| Blend YieldBlox | 3 | Governance contract | Review proposal, vote and execution permissions and the restricted pool state. |
| BLNT Fixed V3 | 0 | Status controller | Review the controller separately and test the exact BLNT binary. |
| BLNT YieldBlent | 0 | Account | Verify signers, weights and thresholds with the operator. |

[Recorded entries, program identities and exports](../web/public/permissions.json) describe a snapshot. Both controllers expose status changes and acceptance of administration. Neither showed a nomination or general execution method in its exports. A method name cannot prove who can invoke it. The BLNT pools use different code from Blend. Review the [Blend interface](https://github.com/blend-capital/blend-contracts-v2/blob/v2.0.0/pool/src/contract.rs) alongside the deployed code and recheck permissions before relying on a result.

## Can the operator get the pool back?

[Inspect the drill](https://splitproof.cc/pools.html#mandate) or [download the record](../web/public/mandate.json). Two independently generated testnet keys ran in separate processes on one machine under our control. No outside operator participated. The operator installed the unmodified Blend pool program with synthetic assets, a test feed and a demo backstop. The [gate](../contracts/mandate/src/lib.rs) is a testnet prototype.

1. The pool [lent 1 tUSD directly](https://stellar.expert/explorer/testnet/tx/f3620c11639eb4b6d58897bd5b3bea33510909fd37b3199c089df878e43b923a) before the handover.
2. Nomination left the original admin in control. [Acceptance and freeze](https://stellar.expert/explorer/testnet/tx/4079ca81480385d53ee28e09387130eac5bceb046d5deb4db1f6dab464019278) closed the pool. Contract probes for submit, submit with allowance and flash loan returned 1206. A status update returned 1204. These were in-contract probes.
3. The operator pinned a single-use ceiling equal to B’s simulated offer under a 45% joint liquidity cut. The gate reads no live quote. One unit above the ceiling paid zero. [The exact draw](https://stellar.expert/explorer/testnet/tx/c2ea44252adca7d390228346ea41bd8f4421eaa96ca9ac4dc497eb6860303f6e) opened, lent 53.4448539 tUSD and froze the pool in one transaction. A replay paid zero. A smaller draw also consumes the grant.
4. The gate can only nominate the original administrator for return. [The operator accepted](https://stellar.expert/explorer/testnet/tx/25dd20796dcac47f6ff38cc39bf2931b61515f8d4c9aecc809ed3db2a3bb6dcb) while frozen, explicitly reopened, checked the retired gate paid zero and borrowed 1 tUSD directly again. The operator repaid all debt and froze the pool. The oracle stayed unchanged.

The 37 transactions span 180 seconds of ledger time. They are separate from the 34 receipts in the film. The experiment demonstrates a reversible change of control. The original operator relies on the gate to return control during delegation. A production handover would require audited recovery and upgrade procedures and approval from the actual administrator.

## Reproduce the checks

From the repository root run `node verify.mjs --mandate` to replay the recorded matrix and verify the testnet transactions against Horizon. Use `--mandate --offline` for local evidence when testnet history expires. Run `node verify.mjs` for the film. Neither verifier signs transactions. To take a fresh read-only mainnet snapshot after installing web dependencies, run `cd web && node permissions.mjs`. The new file lands in the repository’s target directory. The [testnet runner](../web/mandate.mjs) creates new transactions and is unnecessary for verification.
