# What the other scripts share. SOURCE is the testnet identity that signs.
export STELLAR_ACCOUNT="${SOURCE:-splitproof}" STELLAR_NETWORK=testnet
# Offer 0.1 test XLM to get into a ledger. At the minimum, many never get in on a busy day.
export STELLAR_INCLUSION_FEE=1000000
OUT=target/wasm32v1-none/release
FILE=deployments/testnet.json

# Testnet is sometimes busy. Try three times, and say why if it never works.
testnet() {
  local errors
  errors=$(mktemp)
  for _ in 1 2 3; do
    if stellar "$@" 2>"$errors" </dev/null; then return; fi
    sleep 5
  done
  cat "$errors" >&2
  return 1
}

# Read a value of the deployment, or set one of `live`.
deployed() { node -p "require('./$FILE').$1"; }
write_live() {
  node -e '
    const [file, ...pairs] = process.argv.slice(1);
    const deployment = require(`./${file}`);
    deployment.live ??= {};
    for (let i = 0; i < pairs.length; i += 2) deployment.live[pairs[i]] = pairs[i + 1];
    require("fs").writeFileSync(file, `${JSON.stringify(deployment, null, 2)}\n`);
  ' "$FILE" "$@"
}
