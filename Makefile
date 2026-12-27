.PHONY: build test check

build:
	stellar contract build

test: build
	cargo test

check:
	cargo fmt --check
	cargo clippy --all-targets -- -D warnings
