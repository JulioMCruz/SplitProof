#!/usr/bin/env bash
# Build everything and deploy the demo to Stellar testnet, with a registry of its own for real stocks.
# Needs a funded testnet identity:  stellar keys generate splitproof --network testnet --fund
# The deployer gets no power over the demo. It is the only reporter of the registry.
set -euo pipefail
cd "$(dirname "$0")/.."

SOURCE="${SOURCE:-splitproof}"
OUT=target/wasm32v1-none/release
FILE=deployments/testnet.json

testnet() { stellar "$@" --source "$SOURCE" --network testnet 2>/dev/null; }
# Keep the code on the network for three months. Otherwise the first visitor pays for that.
upload() {
  local hash
  hash=$(testnet contract upload --wasm "$1")
  testnet contract extend --wasm-hash "$hash" --durability persistent \
    --ledgers-to-extend 1600000 --ttl-ledger-only >/dev/null
  echo "$hash"
}

make build
me=$(stellar keys address "$SOURCE" 2>/dev/null)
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
stage=$(stellar contract deploy --wasm "$OUT/demo_stage.wasm" --source "$SOURCE" --network testnet -- \
  --parts "{\"dollar\":\"$dollar\",\"feed\":\"$feed\",\"registry\":\"$shares\",\"oracle\":\"$oracle\",
            \"multiply\":\"$multiply\",\"pool\":\"$pool\",\"backstop\":\"$backstop\",\"sndk\":\"$sndk\",\"ibm\":\"$ibm\"}" 2>/dev/null)
for stock in "$sndk" "$ibm"; do
  stellar contract invoke --id "$stock" --source "$SOURCE" --network testnet -- \
    set_admin --new_admin "$stage" >/dev/null 2>&1
done

# REGISTRY=C... keeps a registry that already has the share counts.
registry=${REGISTRY:-$(stellar contract deploy --wasm-hash "$shares" --source "$SOURCE" \
  --network testnet -- --reporters "[\"$me\"]" --threshold 1 2>/dev/null)}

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
    "blend_pool_v2": "$pool"
  }
}
JSON
cat "$FILE"
./scripts/report.sh
