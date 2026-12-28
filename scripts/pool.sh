#!/usr/bin/env bash
# Open a lending pool on testnet that stays: Blend v2.1's own contract, with SplitProof as its only
# oracle. Circle's test dollars are lent against test SNDK, at the price of today. SOURCE lends them.
# Anyone can take a loan there with `cd web && npm run loan`.
# ORACLE=C... opens one for an oracle of your own that has listed the same test stock, or the token in
# COLLATERAL=C..., such as a vault.
set -euo pipefail
cd "$(dirname "$0")/.."

source scripts/testnet.sh
UNIT=10000000
LENT=1000

me=$(testnet keys address "$STELLAR_ACCOUNT")
backstop=$(deployed backstop)
stock=${COLLATERAL:-$(deployed live.stock)}
usdc=$(deployed live.usdc)
dollars=USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5

oracle=${ORACLE:-$(deployed live.oracle)}
pool=$(testnet contract deploy --wasm-hash "$(deployed wasm.blend_pool_v2)" -- --admin "$me" \
  --name "SplitProof" --oracle "$oracle" --bstop_rate 1000000 --max_positions 4 \
  --min_collateral 0 --backstop_id "$backstop" --blnd_id "$backstop")
pool() { testnet contract invoke --id "$pool" -- "$@" >/dev/null; }

# The stock counts as collateral at 70% of its value. Dollars can be borrowed.
reserve() {
  local config="{\"index\":$2,\"decimals\":7,\"c_factor\":$3,\"l_factor\":$4,\"util\":5000000,
    \"max_util\":9500000,\"r_base\":1000,\"r_one\":500000,\"r_two\":1000000,\"r_three\":5000000,
    \"reactivity\":0,\"supply_cap\":\"9223372036854775807\",\"enabled\":true}"
  pool queue_set_reserve --asset "$1" --metadata "$config"
  pool set_reserve --asset "$1"
}
reserve "$stock" 0 7000000 0
reserve "$usdc" 1 0 9500000
pool set_status --pool_status 0

# Test dollars from Stellar's own exchange.
testnet tx new change-trust --line "$dollars" >/dev/null
testnet tx new path-payment-strict-receive --send-asset native --send-max $((2 * LENT * UNIT)) \
  --destination "$me" --dest-asset "$dollars" --dest-amount $((LENT * UNIT)) >/dev/null
pool submit --from "$me" --spender "$me" --to "$me" \
  --requests "[{\"address\":\"$usdc\",\"amount\":\"$((LENT * UNIT))\",\"request_type\":0}]"
echo "Pool $pool"
[ -z "${ORACLE:-}" ] || exit 0

# Test stock for sale at 100 XLM, for whoever wants a loan.
testnet tx new manage-sell-offer --selling "SNDK:$me" --buying native --amount $((1000 * UNIT)) \
  --price 100:1 >/dev/null

# A first loan that stays open, from an account of its own.
write_live pool "$pool" borrower "$me"
borrower=$(npm run -s --prefix web loan -- --keep | tee /dev/stderr | sed -n 's/^Borrower //p')
write_live borrower "$borrower"
