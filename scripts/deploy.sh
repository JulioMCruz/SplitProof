#!/usr/bin/env bash
# Build everything and deploy the demo to Stellar testnet, with a registry of its own for real stocks.
# Needs a funded testnet identity:  stellar keys generate splitproof --network testnet --fund
# The deployer gets no power over the demo. It is the only reporter of the registry.
set -euo pipefail
cd "$(dirname "$0")/.."

source scripts/testnet.sh

make build
me=$(testnet keys address "$STELLAR_ACCOUNT")
dollar=$(upload "$OUT/share_token.wasm")
feed=$(upload "$OUT/demo_feed.wasm")
shares=$(upload "$OUT/share_registry.wasm")
oracle=$(upload "$OUT/splitproof_oracle.wasm")
multiply=$(upload "$OUT/demo_multiply.wasm")
pool=$(upload vendor/blend_pool_v2.wasm)
backstop=$(testnet contract deploy --wasm "$OUT/demo_backstop.wasm")

# The stage becomes the only administrator of its test stocks, so each deployment issues new ones.
now=$(date -u +%m%d%H%M)
sndk=$(testnet contract asset deploy --asset "SNDK$now:$me")
ibm=$(testnet contract asset deploy --asset "IBM$now:$me")
stage=$(testnet contract deploy --wasm "$OUT/demo_stage.wasm" -- \
  --parts "{\"dollar\":\"$dollar\",\"feed\":\"$feed\",\"registry\":\"$shares\",\"oracle\":\"$oracle\",
            \"multiply\":\"$multiply\",\"pool\":\"$pool\",\"backstop\":\"$backstop\",\"sndk\":\"$sndk\",\"ibm\":\"$ibm\"}")
for stock in "$sndk" "$ibm"; do
  testnet contract invoke --id "$stock" -- set_admin --new_admin "$stage" >/dev/null
done

# The network names a contract's code by its SHA-256.
code_of() { shasum -a 256 "$OUT/$1.wasm" | cut -d" " -f1; }
# REGISTRY=C... keeps a registry that already has the share counts.
registry=${REGISTRY:-$(testnet contract deploy --wasm-hash "$shares" -- \
  --reporters "[\"$me\"]" --threshold 1)}

cat > "$FILE" <<JSON
{
  "network": "testnet",
  "stage": "$stage",
  "sndk": "$sndk",
  "ibm": "$ibm",
  "backstop": "$backstop",
  "registry": "$registry",
  "wasm": {
    "splitproof_oracle": "$oracle",
    "share_registry": "$shares",
    "share_token": "$dollar",
    "demo_feed": "$feed",
    "demo_multiply": "$multiply",
    "demo_backstop": "$(code_of demo_backstop)",
    "demo_stage": "$(code_of demo_stage)",
    "signed_feed": "$(code_of signed_feed)",
    "feed_router": "$(code_of feed_router)",
    "blend_pool_v2": "$pool"
  }
}
JSON
cat "$FILE"
./scripts/live.sh
