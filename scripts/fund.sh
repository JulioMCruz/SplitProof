#!/usr/bin/env bash
# Deploy the fund's demo to testnet: a stand-in fund with the same switches as BENJI, and the stage
# that plays it. Run deploy.sh first. Every visitor then gets a vault, a SplitProof and two Blend
# pools of their own, from the code uploaded here.
set -euo pipefail
cd "$(dirname "$0")/.."

source scripts/testnet.sh
# Circle's test dollar on testnet.
USDC=CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA

make build
vault=$(upload "$OUT/vault.wasm")
oracle=$(upload "$OUT/splitproof_oracle.wasm")
stage_code=$(upload "$OUT/fund_stage.wasm")
# The price that does not wait, for `npm run vault-alone`.
usual=$(upload "$OUT/demo_vault_price.wasm")

# An account of its own issues tFUND. It approves every holder, and can freeze and take back shares.
name="tfund-$(date -u +%m%d%H%M)"
testnet keys generate "$name" --fund >/dev/null
issuer=$(testnet keys address "$name")
testnet tx new set-options --source "$name" \
  --set-required --set-revocable --set-clawback-enabled >/dev/null
fund=$(testnet contract asset deploy --asset "tFUND:$issuer")

stage=$(testnet contract deploy --wasm-hash "$stage_code" -- \
  --parts "{\"vault\":\"$vault\",\"feed\":\"$(deployed wasm.demo_feed)\",\"oracle\":\"$oracle\",
            \"pool\":\"$(deployed wasm.blend_pool_v2)\",\"backstop\":\"$(deployed backstop)\",
            \"fund\":\"$fund\",\"usdc\":\"$USDC\"}")
# The stage becomes the only administrator, and then the issuer's key stops working for good.
testnet contract invoke --id "$fund" --source "$name" -- set_admin --new_admin "$stage" >/dev/null
testnet tx new set-options --source "$name" --master-weight 0 >/dev/null
testnet keys rm "$name" --force >/dev/null

write_to fund stage "$stage" token "$fund" issuer "$issuer" usdc "$USDC"
node -e '
  const [file, vault, oracle, stage, usual] = process.argv.slice(1);
  const deployment = require(`./${file}`);
  deployment.fund.wasm = { vault, splitproof_oracle: oracle, fund_stage: stage, demo_vault_price: usual };
  require("fs").writeFileSync(file, `${JSON.stringify(deployment, null, 2)}\n`);
' "$FILE" "$vault" "$oracle" "$stage_code" "$usual"
node -p "JSON.stringify(require('./$FILE').fund, null, 2)"
