#!/usr/bin/env bash
# What happens when nobody announces a split. An example stock goes from one share a token to eight,
# all at once. SplitProof has no price from before to compare with, so the pool stops lending until
# the guardian says what a token is worth. Takes about two minutes on testnet.
# SOURCE plays everybody: the feed, the reporter, the guardian and the borrower.
set -euo pipefail
cd "$(dirname "$0")/.."

source scripts/example.sh

AFTER=8000000000000000000

open_pool 6400000000

report "$AFTER" "$(date +%s)"
echo "Without warning, a token stands for 8 shares. The feed still says \$640 a share."
closed "the price is from before"
share_price 800000000
echo "The feed says \$80 a share."
closed "nobody recorded a price before the split"
request_for "$usdc" 200000000 5
step "Paid back \$20. That always works." "$pool" "${request[@]}"
terms_for "$AFTER" 6400000000
step "The guardian says that a token is worth \$640." "$oracle" "${terms[@]}"
request_for "$usdc" 500000000 4
step "Asked for the \$50 again: lent." "$pool" "${request[@]}"
