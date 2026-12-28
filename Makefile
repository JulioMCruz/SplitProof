.PHONY: demo web build test check proof

# The three stories on Stellar testnet, in the terminal. Needs only Node.
demo: web/node_modules
	cd web && npm run -s demo

# The same demo as a page.
web: web/node_modules
	cd web && npm run dev

web/node_modules: web/package-lock.json
	cd web && npm ci --silent
	@touch web/node_modules

build:
	stellar contract build

test: build
	cargo test

# The numbers of the README, printed by the tests that measure them. Needs only Rust.
proof:
	@scripts/proof.sh

check:
	cargo fmt --check
	cargo clippy --all-targets -- -D warnings
