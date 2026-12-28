#!/usr/bin/env bash
# What happens when the numbers cannot settle it. An example stock splits 5 for 4, and its new price
# fits the old share count too. SplitProof does not guess: the pool stops lending until the guardian
# says what a token is worth, and then it lends again. Takes about four minutes on testnet.
# SOURCE plays everybody: the feed, the reporter, the guardian and the borrower.
set -euo pipefail
cd "$(dirname "$0")/.."

source scripts/testnet.sh

ONE=1000000000000000000
AFTER=1250000000000000000
SHARE='{"Other":"EXAMPLE"}'

call() { local id=$1; shift; testnet contract invoke --id "$id" -- "$@"; }
# Do one step, say what it was, and print its receipt.
step() {
  local say=$1 id=$2 log
  shift 2
  log=$(stellar contract invoke --id "$id" -- "$@" 2>&1 >/dev/null </dev/null) || { echo "$log" >&2; exit 1; }
  echo "$say"
  grep -o 'https://stellar.expert/explorer/testnet/tx/[0-9a-f]*' <<<"$log" | head -1
}
# This has to fail.
refused() {
  local say=$1 id=$2
  shift 2
  if stellar contract invoke --id "$id" -- "$@" >/dev/null 2>&1 </dev/null; then
    echo "It went through, and it should not: $say" >&2
    exit 1
  fi
  echo "$say"
}
share_price() { call "$feed" set_price --asset "$SHARE" --price "$1" >/dev/null; }
report() { call "$registry" report --reporter "$me" --reports "[{\"token\":\"$stock\",\"count\":{
  \"before\":\"$ONE\",\"after\":\"$1\",\"effective_at\":$2,\"origin\":\"example\"}}]" >/dev/null; }
# Set `terms` to list the stock at a share count and the value of a token.
terms_for() {
  terms=(list --token "$stock" --feed_asset "$SHARE" --source "{\"Registry\":\"$registry\"}"
    --expected "{\"multiplier\":\"$1\",\"price\":\"$2\"}"
    --rules '{"close_before":60,"max_move_bps":2000,"max_price_age":3600,"max_mark_age":3600,
      "max_count_age":3600,"watch_for":3600}')
}
# Set `request` to one request to the pool: 2 puts up collateral, 4 borrows and 5 pays back.
request_for() {
  request=(submit --from "$me" --spender "$me" --to "$me"
    --requests "[{\"address\":\"$1\",\"amount\":\"$2\",\"request_type\":$3}]")
}

make build >/dev/null 2>&1
me=$(testnet keys address "$STELLAR_ACCOUNT")
stock=$(deployed live.stock)
usdc=$(deployed live.usdc)
feed=$(testnet contract deploy --wasm "$OUT/demo_feed.wasm" -- --owner "$me")
registry=$(testnet contract deploy --wasm "$OUT/share_registry.wasm" -- --reporters "[\"$me\"]" --threshold 1)
oracle=$(testnet contract deploy --wasm "$OUT/splitproof_oracle.wasm" -- --guardian "$me" --feed "$feed")

share_price 4000000000
call "$feed" set_price --asset "{\"Stellar\":\"$usdc\"}" --price 10000000 >/dev/null
report "$ONE" 0
terms_for "$ONE" 4000000000
call "$oracle" "${terms[@]}" >/dev/null
pool=$(ORACLE=$oracle ./scripts/pool.sh | sed -n 's/^Pool //p')
echo "Pool $pool, oracle $oracle"

request_for "$stock" 10000000 2
call "$pool" "${request[@]}" >/dev/null
request_for "$usdc" 1000000000 4
step "A share costs \$400. Borrowed \$100 against one token." "$pool" "${request[@]}"

splits_at=$(($(date +%s) + 130))
report "$AFTER" "$splits_at"
step "A 5 for 4 split is announced. Recorded the price before it." "$oracle" mark --token "$stock"
sleep $((splits_at - $(date +%s) + 10))
share_price 3200000000
echo "The split took effect. A share costs \$320, which fits 1.25 shares a token, and 1 share too."
refused "Tried to reopen: refused, the numbers cannot settle it." "$oracle" reopen --token "$stock"
request_for "$usdc" 500000000 4
refused "Asked for \$50 more: refused, no price." "$pool" "${request[@]}"
request_for "$usdc" 200000000 5
step "Paid back \$20. That always works." "$pool" "${request[@]}"
terms_for "$AFTER" 4000000000
step "The guardian says that a token is worth \$400." "$oracle" "${terms[@]}"
request_for "$usdc" 500000000 4
step "Asked for the \$50 again: lent." "$pool" "${request[@]}"
