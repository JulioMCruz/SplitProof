// These are recorded outcomes, not an alternative implementation of the contract.
// Feed B duplicates A to illustrate the information missing from price consensus.
export const comparisons = [
  { label:"Count first", symbol:"SNDK", cents:75516, shares:8,
    control:"The pool lends another $20,000.",
    guarded:"No quote. The pool refuses the increase.",
    hash:"539a3fbea251a5f3bbe9477fe3f1094d249c540c7e5c553a578ada8943be0322" },
  { label:"Price first", symbol:"SNDK", cents:8991, shares:1,
    control:"Liquidation starts on a healthy loan.",
    guarded:"No quote. Liquidation cannot start.",
    hash:"1975d04fbf046535aa2141194415f3515c31d350648efefaeed56cdb9fbdbecc" },
  { label:"Both updated", symbol:"SNDK", cents:8991, shares:8,
    control:"Already overextended. No room for $500.",
    guarded:"Quote restored. A $500 loan goes through.",
    hash:"112bb72b0363d33b5c24f5fe01bbe94b9747113043026aa69c530f598747aa1c" },
  { label:"IBM down 22%", symbol:"IBM", cents:22637, shares:1,
    control:"The 20% guard blocks liquidation of $1,900 in debt.",
    guarded:"No split announced. The auction starts.",
    hash:"a3c61a1e3aa64216f5a7a0bfa3c028378e28a12ab609b6ca3b9f488409316d3a" },
] as const;

export function comparison(index:number) {
  const row = comparisons[index];
  const value = row.cents * row.shares * 10;
  const before = row.symbol === "IBM" ? 29023 : 75516;
  return {...row, value, priceGuard:Math.abs(row.cents-before)*100 > before*20};
}
