# What the example splits share: a stock of their own, a Blend pool that takes it, and the steps.
source scripts/testnet.sh

ONE=1000000000000000000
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
# This has to fail, and for this reason. Anything else is a problem of the run.
refused() {
  local say=$1 reason=$2 id=$3 log
  shift 3
  if log=$(stellar contract invoke --id "$id" -- "$@" 2>&1 </dev/null); then
    echo "It went through, and it should not: $say" >&2
    exit 1
  fi
  grep -qF "$reason" <<<"$log" || { echo "$log" >&2; exit 1; }
  echo "$say"
}
# SplitProof has no price for the stock and says that it is not ready, and a Blend pool stops there.
closed() {
  local price
  price=$(call "$oracle" lastprice --asset "{\"Stellar\":\"$stock\"}")
  [ "$price" = null ] || { echo "It should have no price: $price" >&2; exit 1; }
  refused "Tried to reopen: refused, $1." "Error(Contract, #4)" "$oracle" reopen --token "$stock"
  request_for "$usdc" 500000000 4
  refused "Asked for \$50 more: refused, no price." "UnreachableCodeReached" "$pool" "${request[@]}"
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

# Open a pool with a share at this price and one share a token. Borrow $100 against one token.
open_pool() {
  share_price "$1"
  call "$feed" set_price --asset "{\"Stellar\":\"$usdc\"}" --price 10000000 >/dev/null
  report "$ONE" 0
  terms_for "$ONE" "$1"
  call "$oracle" "${terms[@]}" >/dev/null
  pool=$(ORACLE=$oracle ./scripts/pool.sh | sed -n 's/^Pool //p')
  echo "Pool $pool, oracle $oracle"
  request_for "$stock" 10000000 2
  call "$pool" "${request[@]}" >/dev/null
  request_for "$usdc" 1000000000 4
  step "A share costs \$$(($1 / 10000000)). Borrowed \$100 against one token." "$pool" "${request[@]}"
}
