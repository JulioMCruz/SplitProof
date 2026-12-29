#!/bin/sh
# Runs the tests behind the numbers of the README and prints what they measured: `make proof`. It needs
# Rust, and no keys. The tests never use the network. Every number below is printed by a test.
cd "$(dirname "$0")/.." || exit 1

TESTS="
mainnet:every_payment_of_a_year
dividend:a_month_in_one_payment_with_and_without_the_vault
dividend:what_dividend_day_costs_without_splitproof
dividend:the_vault_alone_does_not_stop_the_sale
fund_days:the_value_falls_first
mainnet:the_lender_is_whole_after_a_crash_in_both_pools
dividend:what_a_crash_on_dividend_day_leaves_missing
mainnet_stock:a_loan_against_real_sndk_needs_nobodys_approval
mainnet_stock:when_real_sndk_splits_only_the_pool_without_splitproof_ends_short
real_splits:every_split_these_stocks_have_had
"
out=$(mktemp -d) || exit 1
trap 'rm -rf "$out"' EXIT
files=$(echo "$TESTS" | sed -n 's/\(.*\):.*/--test \1/p' | sort -u)
# shellcheck disable=SC2086
cargo test --quiet -p splitproof-oracle $files --no-run || exit 1

# One process for each, all at the same time.
for one in $TESTS; do
  cargo test --quiet -p splitproof-oracle --test "${one%:*}" -- --exact "${one#*:}" --nocapture \
    >"$out/${one#*:}" 2>&1 || touch "$out/${one#*:}.failed" &
done
wait

wrong=0
echo "proof | Each fund starts with \$1,000,000 | Blend alone | Blend with SplitProof" >"$out/table"
for one in $TESTS; do
  row=$(grep -o 'proof | .*' "$out/${one#*:}")
  if [ -e "$out/${one#*:}.failed" ] || [ -z "$row" ]; then
    wrong=$((wrong + 1))
    row="proof | FAILED: ${one#*:} | |"
  fi
  echo "$row" >>"$out/table"
done
awk -F ' *[|] *' '
  { for (i = 2; i <= 4; i++) { cell[NR, i] = $i; if (length($i) > wide[i] && $2 !~ /^FAILED/) wide[i] = length($i) } }
  END { for (n = 1; n <= NR; n++) printf "%-*s  %-*s  %s\n", wide[2], cell[n, 2], wide[3], cell[n, 3], cell[n, 4] }
' "$out/table"
if [ "$wrong" -gt 0 ]; then
  echo "$wrong of the tests failed or printed no line." >&2
  exit 1
fi
