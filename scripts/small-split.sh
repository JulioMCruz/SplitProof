#!/usr/bin/env bash
# What happens when the numbers cannot settle it. An example stock splits 5 for 4, and its new price
# fits the old share count too. SplitProof does not guess: the pool stops lending until the guardian
# says what a token is worth, and then it lends again. Takes about four minutes on testnet.
# SOURCE plays everybody: the feed, the reporter, the guardian and the borrower.
set -euo pipefail
cd "$(dirname "$0")/.."

source scripts/example.sh

AFTER=1250000000000000000

open_pool 4000000000

splits_at=$(($(date +%s) + 130))
report "$AFTER" "$splits_at"
step "A 5 for 4 split is announced. Recorded the price before it." "$oracle" mark --token "$stock"
sleep $((splits_at - $(date +%s) + 10))
share_price 3200000000
echo "The split took effect. A share costs \$320, which fits 1.25 shares a token, and 1 share too."
closed "the numbers cannot settle it"
request_for "$usdc" 200000000 5
step "Paid back \$20. That always works." "$pool" "${request[@]}"
terms_for "$AFTER" 4000000000
step "The guardian says that a token is worth \$400." "$oracle" "${terms[@]}"
request_for "$usdc" 500000000 4
step "Asked for the \$50 again: lent." "$pool" "${request[@]}"
