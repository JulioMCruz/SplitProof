#!/usr/bin/env bash
# Build SplitProof as it was when the stocks went on testnet, to compare it with the code they run. That was
# before it learned about dividends. Funds run the code of today, which `make build` builds.
set -euo pipefail
cd "$(dirname "$0")/.."

COMMIT=4354955
OUT=target/earlier/target/wasm32v1-none/release/splitproof_oracle.wasm

[ -d target/earlier ] || git clone --quiet --shared . target/earlier
git -C target/earlier checkout --quiet "$COMMIT"
(cd target/earlier && CARGO_TARGET_DIR=target stellar contract build --package splitproof-oracle)

on_testnet=$(node -p 'require("./deployments/testnet.json").wasm.splitproof_oracle')
echo "$on_testnet  $OUT" | shasum -a 256 --check
