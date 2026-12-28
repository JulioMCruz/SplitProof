#!/usr/bin/env bash
# Rehearse a split on testnet, start to end, with nobody but the keeper looking after it: a test stock
# at SanDisk's prices, a split four minutes ahead, and `npm run keep` once before and once after.
# SOURCE plays the feed, the reporter and the guardian who listed the stock.
set -euo pipefail
cd "$(dirname "$0")/.."

source scripts/testnet.sh

call() { local id=$1; shift; testnet contract invoke --id "$id" -- "$@"; }
keep() { npm run -s --prefix web keep -- "$oracle" "$registry"; }
report() { call "$registry" report --reporter "$me" --reports "[{\"token\":\"$stock\",\"count\":{
  \"before\":\"1000000000000000000\",\"after\":\"$1\",\"effective_at\":$2,\"origin\":\"rehearsal\"}}]" >/dev/null; }

make build >/dev/null 2>&1
me=$(testnet keys address "$STELLAR_ACCOUNT")
feed=$(testnet contract deploy --wasm "$OUT/demo_feed.wasm" -- --owner "$me")
registry=$(testnet contract deploy --wasm "$OUT/share_registry.wasm" -- --reporters "[\"$me\"]" --threshold 1)
oracle=$(testnet contract deploy --wasm "$OUT/splitproof_oracle.wasm" -- --guardian "$me" --feed "$feed")
stock=$(deployed live.stock)
echo "Oracle $oracle"

call "$feed" set_price --asset '{"Other":"SNDK"}' --price 7551600000 >/dev/null
report 1000000000000000000 0
call "$oracle" list --token "$stock" --feed_asset '{"Other":"SNDK"}' \
  --source "{\"Registry\":\"$registry\"}" --expected '{"multiplier":"1000000000000000000","price":"7551600000"}' \
  --rules '{"close_before":60,"max_move_bps":2000,"max_price_age":3600,"max_mark_age":3600,
    "max_count_age":3600,"watch_for":3600}' >/dev/null
splits_at=$(($(date +%s) + 240))
report 8000000000000000000 "$splits_at"
echo "8 for 1 split announced for $(date -u -r "$splits_at" 2>/dev/null || date -u -d "@$splits_at")"
keep

sleep $((splits_at - $(date +%s) + 15))
call "$feed" set_price --asset '{"Other":"SNDK"}' --price 899100000 >/dev/null
echo "The split took effect, and the feed publishes \$89.91"
keep
call "$oracle" lastprice --asset "{\"Stellar\":\"$stock\"}"
