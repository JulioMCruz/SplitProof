#!/usr/bin/env bash
# Put SplitProof on testnet between real prices and real share counts: a feed that only accepts what
# the publisher signed, a router that asks Reflector about dollars, and an oracle for every stock that
# has a price now. SOURCE becomes its guardian. Then open a lending pool on top.
set -euo pipefail
cd "$(dirname "$0")/.."

source scripts/testnet.sh
export PRICE_FEED_URL="${PRICE_FEED_URL:-https://pricefeed.perkos.xyz}"
# Reflector's feed for currencies and Circle's test dollar, both on testnet.
REFLECTOR=CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63
USDC=CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA

make build
publisher=$(curl -fsS "$PRICE_FEED_URL/v1" | node -p 'JSON.parse(require("fs").readFileSync(0)).publisher')
key=$(cd web && node -p \
  'Buffer.from(require("@stellar/stellar-sdk").StrKey.decodeEd25519PublicKey(process.argv[1])).toString("hex")' \
  "$publisher")
me=$(testnet keys address "$STELLAR_ACCOUNT")
feed=$(testnet contract deploy --wasm "$OUT/signed_feed.wasm" -- --publisher "$key")
router=$(testnet contract deploy --wasm "$OUT/feed_router.wasm" -- --main "$feed" \
  --routes "[{\"asset\":{\"Stellar\":\"$USDC\"},\"feed\":\"$REFLECTOR\",\"name\":{\"Other\":\"USDC\"}}]")
oracle_hash=$(upload "$OUT/splitproof_oracle.wasm")
oracle=$(testnet contract deploy --wasm-hash "$oracle_hash" -- \
  --guardian "$me" --feed "$router")
# The real SNDK token lives on Stellar's main network. This one stands for the same 8 shares.
stock=$(testnet contract id asset --asset "SNDK:$me")
stellar contract asset deploy --asset "SNDK:$me" >/dev/null 2>&1 || true
write_live oracle_hash "$oracle_hash" publisher "$publisher" feed "$feed" router "$router" oracle "$oracle" \
  stock "$stock" issuer "$me" usdc "$USDC"
echo "Feed $feed, router $router, oracle $oracle"

./scripts/report.sh
npm run -s --prefix web prices -- --listings > target/listings.txt
while read -r symbol token feed_asset source expected; do
  testnet contract invoke --id "$oracle" -- list --token "$token" --feed_asset "$feed_asset" \
    --source "$source" --expected "$expected" \
    --rules '{"close_before":21600,"max_move_bps":2000,"max_price_age":86400,"max_mark_age":86400,
      "max_count_age":21600,"watch_for":259200}' >/dev/null
  testnet contract invoke --id "$oracle" -- set_schedule --token "$token" \
    --schedule '{"period":3600,"offset":1380,"grace":300}' >/dev/null
  echo "Listed $symbol with hourly confirmations"
done < target/listings.txt

./scripts/pool.sh
