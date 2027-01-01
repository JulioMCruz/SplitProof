# Signed proposals for Blend integrators

[Get a signed example](https://splitproof.cc/api/proposals?mode=example&borrower=A&amount=10) · [Try the signature checks](https://splitproof.cc/pools.html#proposal) · [OpenAPI 3.1](https://splitproof.cc/proposals.openapi.json) · [Node consumer](../sdk/examples/proposal.mjs)

A lending interface can show the maximum additional USDC supported by one account and a joint sale. A reviewer can check the amount without trusting the interface and acknowledge exactly the same proposal. The decision is informational. It cannot reserve funds, submit a transaction or change a pool. No access to a wallet is required.

[Sign and export curator decisions](TICKETS.md#curator-workflow) or [inspect an enforced limit on testnet](TICKETS.md). The testnet ticket is a separate signature with separate authorization. Mainnet proposals remain advisory.

## Reproduce in an independent Node 24 project

```sh
npm install https://splitproof.cc/sdk/v0.11.0/splitproof-sdk-0.11.0.tgz
node node_modules/@splitproof/sdk/examples/proposal.mjs --out original.json --demo-review
node node_modules/@splitproof/sdk/examples/proposal.mjs --file original.json
node node_modules/@splitproof/sdk/examples/proposal.mjs --live --out latest.json
```

The first two commands should give EXAMPLE, LIMIT and 8.8885411 USDC. The second works offline. Use a new output filename each time. The live response depends on ledger alignment and current positions. Its validity is at most 60 seconds. The CLI returns code 2 for a verified but expired record. The browser can generate a temporary reviewer key. That demonstration establishes file integrity, not independent approval or operator identity.

## GET /api/proposals

Public, read-only and usable from a browser. No API key or billing is required. Query strings are visible to the service. Use only public addresses and a random non-sensitive reference. Use the SDK to construct the request.

| Parameter | Meaning |
|---|---|
| mode | Required. `example` always uses the recorded Fixed v2.1 ledger 66,293,714. `live` reads mainnet again with no fallback. |
| borrower | Required. Full public address or A–J in the supplied order. The account must qualify for the [XLM/USDC screen](POOLS.md). |
| amount | Required. Positive USDC decimal with at most seven places. |
| pool | Optional Stellar contract. Defaults to Blend Fixed v2.1. The reader checks the program, registration, backstop, oracle and reserves. |
| accounts | Ordered, comma-separated list of up to ten distinct public account or contract IDs. Defaults to the three [example addresses](../sdk/src/proposal-sample.json). Required for other pools. |
| shockBps, aprBps | Integer basis points from 0 to 10,000. Defaults are 0 and 1,000. The shock reduces valuations and quotes. The APR only affects the gross interest illustration. |
| reference | Optional 32 lowercase hexadecimal characters. Generate a new 16-byte random reference per live request and compare with your original value. A reference is not a transaction or a reservation. |

Unknown and duplicate inputs return 400. If no eligible screen is available, expect 422. Source, time or signature errors can return 503. Treat any non-200, timeout, verification error, unexpected intent, stale result or missing position as unavailable. Do not silently use an example. Do not send credentials, private keys, quotes, proposed decisions or arbitrary documents. The service fetches its own evidence. Identical pending reads can share one fetch within an instance. This public prototype does not guarantee uptime or throughput.

## Check the same request offline

```js
import { SplitProof as S } from "@splitproof/sdk";
import { randomBytes } from "node:crypto";
const intent = {
  ...S.exampleIntent(), mode: "live", amount: "10",
  reference: randomBytes(16).toString("hex"),
};
const { file } = await S.fetchProposal(intent);
const v = await S.verifyProposal(file, intent);
if (v.state !== "CURRENT") throw Error("Refresh required");
console.log(v.file.proposal.result.request);
```

Keep your expected intent separately, with the ordered account list. The SDK pins the [issuer key](../sdk/src/report-key.json). It checks the Ed25519 signature on the versioned payload, request, network, policy, time bounds and SHA-256 digest of the canonical snapshot. It recomputes the [account and shared limits](REQUESTS.md) and the 30-day interest from the signed numeric book. The API does not accept a caller-provided book. A caller-selected sample is not the entire loan book. The ordered accounts, eligible positions and original evidence are visible to the reviewer.

The signed proposal includes the provider timestamp and the observation time. The live cutoff is the earlier of observation plus 60 seconds and oldest price plus 900 seconds. Check again when displaying a saved result. The verifier can return EXPIRED for authentic historical evidence. EXAMPLE has expiry zero and never becomes CURRENT. A positive screen is not approval. An existing deficit gives HOLD. LIMIT proposes a reduction. No counteroffer consumes capacity automatically.

To additionally reconstruct the book from Stellar XDR and path records, run `node web/verify-proposal.mjs original.json intent.json` from the repository with web dependencies installed. The second file is your original intent. Without it, this is an archive self-check. The browser also checks the XDR. Offline replay verifies the signed evidence and computations, not independent consensus inclusion. For an independent observation, query the public pool again. A later ledger can yield a different proposal.

## Separate reviewer acknowledgement

```js
// The reviewer controls privateKey locally. The verifier pins trustedPublicKey separately.
const receipt = await S.signReview(file, intent, privateKey);
const verified = await S.verifyReview(file, intent, receipt, trustedPublicKey);
console.log(verified.reviewed, verified.state);
```

Use Ed25519 Web Crypto keys. Review receipts bind the complete signed proposal, review time and action REVIEWED_ONLY under a separate message domain. Signing is disabled on expired proposals. For saved receipts, distinguish historical validity from present freshness. Supply `--file review.json --intent intent.json --reviewer trusted-public.jwk` to the consumer. An embedded reviewer key is not proof of identity. Never learn a trusted production key from the file being checked. SplitProof signs the issuer side. It does not sign on behalf of Blend, its administrator or any customer.

These checks are separate from the [testnet loan and liquidation experiments](AFTER-EXPIRY.md). No mainnet loan, escrow or curator adoption is claimed.
