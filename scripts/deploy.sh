#!/usr/bin/env bash
# Build everything and deploy the demo stage to Stellar testnet.
# Needs a funded testnet identity:  stellar keys generate splitproof --network testnet --fund
# The deployer gets no power over any contract.
set -euo pipefail
cd "$(dirname "$0")/.."

SOURCE="${SOURCE:-splitproof}"
NETWORK=testnet
OUT=target/wasm32v1-none/release
FILE=deployments/testnet.json

upload() { stellar contract upload --wasm "$1" --source "$SOURCE" --network "$NETWORK" 2>/dev/null; }

make build
token=$(upload "$OUT/share_token.wasm")
feed=$(upload "$OUT/demo_feed.wasm")
oracle=$(upload "$OUT/splitproof_oracle.wasm")
pool=$(upload vendor/blend_pool_v2.wasm)
backstop=$(stellar contract deploy --wasm "$OUT/demo_backstop.wasm" --source "$SOURCE" --network "$NETWORK" 2>/dev/null)
stage=$(stellar contract deploy --wasm "$OUT/demo_stage.wasm" --source "$SOURCE" --network "$NETWORK" -- \
  --parts "{\"token\":\"$token\",\"feed\":\"$feed\",\"oracle\":\"$oracle\",\"pool\":\"$pool\",\"backstop\":\"$backstop\"}" 2>/dev/null)

mkdir -p deployments
cat > "$FILE" <<JSON
{
  "network": "testnet",
  "stage": "$stage",
  "backstop": "$backstop",
  "wasm": {
    "share_token": "$token",
    "splitproof_oracle": "$oracle",
    "demo_feed": "$feed",
    "blend_pool_v2": "$pool"
  }
}
JSON
cat "$FILE"
