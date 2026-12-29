.PHONY: demo pool web build earlier verify test check proof

# The three stories on Stellar testnet, in the terminal. Needs only Node.
demo: web/node_modules
	cd web && npm run -s demo

# A Blend pool of your own on testnet, with SplitProof as its oracle. Needs Node and the Stellar CLI.
pool: web/node_modules
	./scripts/new-pool.sh

# The same demo as a page.
web: web/node_modules
	cd web && npm run dev

web/node_modules: web/package-lock.json
	cd web && npm ci --silent
	@touch web/node_modules

build:
	stellar contract build

# SplitProof as the stocks on testnet run it, from before it learned about dividends.
earlier:
	./scripts/earlier.sh

# Everything the page says, against Stellar testnet and against the code built here.
verify: web/node_modules build earlier
	cd web && npm run -s verify -- --all

test: build
	cargo test

# The numbers of the README, printed by the tests that measure them. Needs only Rust.
proof:
	@scripts/proof.sh

check:
	cargo fmt --check
	cargo clippy --all-targets -- -D warnings
