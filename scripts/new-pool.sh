#!/usr/bin/env bash
# Open a Blend pool of your own on testnet, with SplitProof as its only oracle: `make pool`. It puts a new
# SplitProof between today's prices and the test SanDisk token, opens a pool that reads it, and asks that
# pool for a loan it gives and for one it refuses. SOURCE is the identity that ends up as the guardian and
# as the owner of the pool. The one it uses without it, `guardian`, is made the first time.
# Takes about two minutes, and needs Node and the Stellar CLI.
set -euo pipefail
cd "$(dirname "$0")/.."

export SOURCE="${SOURCE:-guardian}"
source scripts/testnet.sh
EXPLORER=https://stellar.expert/explorer/testnet

if ! stellar keys address "$SOURCE" >/dev/null 2>&1; then
  testnet keys generate "$SOURCE" --network testnet --fund >/dev/null
  echo "Made a test account called $SOURCE"
fi
me=$(testnet keys address "$SOURCE")
stock=$(deployed live.stock)

echo "1. SplitProof, in front of today's prices"
oracle=$(testnet contract deploy --wasm-hash "$(deployed wasm.splitproof_oracle)" -- \
  --guardian "$me" --feed "$(deployed live.router)")
echo "   $EXPLORER/contract/$oracle"

# How many shares a token stands for, and what it is worth: SplitProof refuses both if they are not
# within 2% of what it reads itself.
echo "2. The SanDisk token goes in its list"
listing=$(npm run -s --prefix web prices -- --listings 2>/dev/null | awk -v token="$stock" '$2 == token')
[ -n "$listing" ] || { echo "SanDisk has no price right now. Try again in a minute." >&2; exit 1; }
read -r _ _ feed_asset source expected <<<"$listing"
testnet contract invoke --id "$oracle" -- list --token "$stock" --feed_asset "$feed_asset" \
  --source "$source" --expected "$expected" \
  --rules '{"close_before":21600,"max_move_bps":2000,"max_price_age":86400,"max_mark_age":86400,
    "max_count_age":21600,"watch_for":259200}' >/dev/null
echo "   $expected"

echo "3. A Blend pool that reads it, with 1,000 test dollars to lend"
pool=$(ORACLE=$oracle ./scripts/pool.sh | sed -n 's/^Pool //p')
echo "   $EXPLORER/contract/$pool"

echo "4. A loan it gives, and one it refuses"
POOL=$pool npm run -s --prefix web loan | sed -n 's/^/   /p'

# What to run on a schedule: it notes the price before a split, and starts it again when the sum fits.
echo "5. The look it needs once an hour, from any account"
npm run -s --prefix web keep -- "$oracle" | sed 's/^/   /'
echo "   npm run --prefix web keep -- $oracle"
