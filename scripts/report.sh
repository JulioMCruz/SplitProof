#!/usr/bin/env bash
# Copy the share counts of the real stocks from Robinhood Chain to the registry on testnet.
# SOURCE has to be one of its reporters. `cd web && npm run stocks` compares both, without a key.
set -euo pipefail
cd "$(dirname "$0")/.."

REPORTER_SECRET=$(stellar keys secret "${SOURCE:-splitproof}" 2>/dev/null) npm run -s --prefix web report
