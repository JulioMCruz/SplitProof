#!/usr/bin/env bash
# Put SplitProof on testnet between real prices and real share counts: a feed that only accepts what
# PUBLISHER signed, and an oracle for every stock that has a price now. SOURCE becomes its guardian.
set -euo pipefail
cd "$(dirname "$0")/.."

SOURCE="${SOURCE:-splitproof}"
PRICE_FEED_URL="${PRICE_FEED_URL:-https://pricefeed.perkos.xyz}"
OUT=target/wasm32v1-none/release
FILE=deployments/testnet.json
export PRICE_FEED_URL

from_file() { node -p "require('./$FILE').$1"; }

make build
publisher=$(curl -fsS "$PRICE_FEED_URL/v1" | node -p 'JSON.parse(require("fs").readFileSync(0)).publisher')
key=$(cd web && node -p \
  'Buffer.from(require("@stellar/stellar-sdk").StrKey.decodeEd25519PublicKey(process.argv[1])).toString("hex")' \
  "$publisher")
me=$(stellar keys address "$SOURCE" 2>/dev/null)
feed=$(stellar contract deploy --wasm "$OUT/signed_feed.wasm" --source "$SOURCE" --network testnet -- \
  --publisher "$key" 2>/dev/null)
oracle=$(stellar contract deploy --wasm-hash "$(from_file wasm.splitproof_oracle)" --source "$SOURCE" \
  --network testnet -- --guardian "$me" --feed "$feed" 2>/dev/null)
node -e '
  const [file, feed, oracle, publisher] = process.argv.slice(1);
  const deployment = require(`./${file}`);
  deployment.live = { feed, oracle, publisher };
  require("fs").writeFileSync(file, `${JSON.stringify(deployment, null, 2)}\n`);
' "$FILE" "$feed" "$oracle" "$publisher"
echo "Feed $feed, oracle $oracle"

./scripts/report.sh
npm run -s --prefix web prices -- --listings > target/listings.txt
while read -r symbol token feed_asset source expected; do
  stellar contract invoke --id "$oracle" --source "$SOURCE" --network testnet -- list \
    --token "$token" --feed_asset "$feed_asset" --source "$source" --expected "$expected" --rules '{"close_before":3600,"max_move_bps":2000,
      "max_price_age":86400,"max_mark_age":7200,"max_count_age":86400,"watch_for":259200}' \
    >/dev/null 2>&1 </dev/null && echo "Listed $symbol" || echo "Could not list $symbol"
done < target/listings.txt
