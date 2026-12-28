#!/usr/bin/env bash
# Copy the share counts of the real stocks from Robinhood Chain to the registry on testnet.
# SOURCE has to be one of its reporters. `cd web && npm run stocks` compares both, without a key.
set -euo pipefail
cd "$(dirname "$0")/.."

SOURCE="${SOURCE:-splitproof}"
registry=$(node -p 'require("./deployments/testnet.json").registry')
reports=target/reports.json

npm run -s --prefix web stocks -- --reports > "$reports"
stellar contract invoke --id "$registry" --source "$SOURCE" --network testnet -- \
  report --reporter "$SOURCE" --reports-file-path "$reports" >/dev/null 2>&1
echo "Reported to $registry"
