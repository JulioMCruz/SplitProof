# A credit desk without pool administration

A Blend analyst can send a signed recommendation to a lending desk even when governance controls the pool. The desk can record, reduce or decline an internal request. An outside borrower can still interact directly with Blend. This feature never changes the pool, reserves liquidity or disburses money.

## Try the handoff

1. Open [borrower B](https://splitproof.cc/#depth). The archived public observation is ledger 66,293,714. Three borrowers share exit liquidity. The requested amount is 100 USDC.
2. Change only the joint sale proceeds. The historical price and individual quotes stay fixed.
3. Choose **Sign recorded scenario**. Alternatively choose **Read current balances**, review the new ledger, simulated result and expiry, then explicitly sign. The table above stays historical. Live proposals expire in at most 60 seconds.
4. Download the receipt, expected order and reviewer key to rehearse the handoff. For a real workflow the desk supplies its own order and pins the reviewer's public key over a separate trusted channel. Accepting all three files from the applicant cannot establish identity.

| Reduction in joint proceeds | Decision | Recommended USDC | Withheld USDC |
| ---: | --- | ---: | ---: |
| 0% | ACCEPT | 100.0000000 | 0.0000000 |
| 45% | REDUCE | 53.4448539 | 46.5551461 |
| 55% | PAUSE | 0.0000000 | 100.0000000 |

The issuer signs the base observation and request through the [public API](PROPOSALS.md). The reviewer signs the source proposal hash, simulated haircut, request reference, recommendation, reason, amount, expiry and scope. A temporary non-exportable browser key lasts for this tab's page session. It is a local demonstration. No independent organization supplied a signature or adopted the tool.

## Consume the decision outside SplitProof

From the repository root with Node 24, put the three files in the root and run the following commands. The consumer uses the SDK for recorded receipts. Live orders also require the Stellar client for a direct read.

```sh
npm install --prefix integrations/credit-desk --ignore-scripts --no-save --package-lock=false
node integrations/credit-desk/accept.mjs receipt.json order.json reviewer.spki ./inbox example
```

Replace the last argument with `live` only for an unexpired live observation. The liquidity haircut remains simulated. The [consumer](../integrations/credit-desk/accept.mjs) checks both keys, request, mode, reference, ledger, snapshot, desk policy and outcome. It creates a record once per reference with exclusive file creation. Repeating the command must fail. A new signature request in the UI creates a new reference. Deduplicate by business order in a real desk and coordinate workers through one durable store. A timestamp from the reviewer is not an independent time attestation.

```js
import {signAdvisory, verifyAdvisory} from "@splitproof/sdk";
const receipt = await signAdvisory(issuerFile, expectedOrder, reviewerPrivateKey);
const result = await verifyAdvisory(receipt, expectedOrder, trustedReviewerSPKI);
```

The expected order contains a normalized proposal intent with a unique 32-character lowercase hex reference, zero price shock and a separate cutBps from 0 to 9900. The reviewer key is Ed25519. Supply the expected public key as base64 SPKI. Verification uses the SDK's pinned issuer and reruns the decision. For a live Fixed v2.1 order the [consumer rechecks the pool and oracle](DIRECT.md) directly before recording. Quotes remain issuer inputs.

## Does the SDK agree with Soroban?

[Run the browser comparison](https://splitproof.cc/sdk.html#parity) or run `node verify.mjs --offline` from the root. Both compare the SDK with [saved integer outputs](../web/public/parity.csv). The CLI also checks the signed observation and original testnet artifacts. Run without `--offline` to check inclusion on Stellar.

The independent reference comes from [the Rust host test](../contracts/committed/tests/ticket.rs) executing the [published testnet WASM](../web/public/wasm/underwrite.wasm) inside the local Soroban host. It reconstructs the original pre-draw state, posts the budget and certifies the two recorded witness votes. Authorization is mocked locally. The test obtains all results through the contract's preview entry point. The original testnet stage is settled and requires active terms for preview.

| Stress | Account room | Group room | Bid cap | Final cap |
| ---: | ---: | ---: | ---: | ---: |
| 37.38% | 2.0949847 | 14.8365317 | 2.0934270 | 2.0934270 |
| 37.39% | 2.0931673 | 14.7508726 | 2.0934270 | 2.0931673 |
| 38.00% | 1.9823040 | 9.5256660 | 2.0934270 | 1.9823040 |
| 38.01% | 1.9804866 | 9.4400068 | 2.0934270 | 1.9804866 |
| 38.45% | 1.9005196 | 5.6710054 | 2.0934270 | 1.9005196 |
| 38.46% | 1.8987022 | 0 | 2.0934270 | 0 |

Counts cover **10,001 local previews × four outputs**. Units in the CSV are 10⁻⁷ tUSD. [Two admissions](UNDERWRITE.md) also have testnet receipts at 38.00% and 38.01%. Rebuild the comparison with the repository toolchain.

```sh
make build
cargo test --locked -p committed --features ticket --test ticket wasm_parity_every_basis_point
node verify.mjs --offline
```

The Rust test fails if any output differs from the saved CSV. Set `SPLITPROOF_EXPORT_PARITY=1` on the cargo command to write a fresh candidate to target/parity.csv instead. Inspect differences before changing the pinned digest. The browser checks the saved file hash and recomputes the SDK outputs on demand.

**Scope.** This is a differential test for the first account of one three-position market book and one certified bid. It uses a combined price and exit shock in whole basis points. It cannot prove equivalence for other books, for arbitrary request queues or for B’s fixed-price liquidity scenario above. The [B contract](DIRECT.md) tests that separate fixed-price scenario. The historical gate and public pool permissions remain separate demonstrations.
