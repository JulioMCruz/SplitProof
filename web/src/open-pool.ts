// The part of the home page for whoever opens a pool: how large its loans can be, and what SplitProof says
// about each of the 47 stock and fund tokens on Stellar right now.

import { loanFor, sizeWords, todayFrom, tokenWords, type Size } from "./home-words.ts";
import sizes from "./loan-sizes.json";
import type { Stock } from "./stocks.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const chosen = (name: string) => Number(document.querySelector<HTMLInputElement>(`[name=${name}]:checked`)!.value);

/** What SplitProof says a token is worth, or nothing when it gives no price. */
const values = new Map<string, number | null>();
const rows = $<HTMLTableElement>("tokens").tBodies[0]!;

/** The debt that would be left without cover, and what this size lends on each token. */
function renderSizes() {
  const loan = chosen("size");
  const size = (sizes as Size[]).find((one) => one.loan === loan && one.fall === chosen("fall"))!;
  const { alone, guarded, say } = sizeWords(size);
  $("size-alone").textContent = alone;
  $("size-with").textContent = guarded;
  $("size-say").textContent = say;
  $("size-head").textContent = `A loan of ${loan}%`;
  for (const row of rows.rows) {
    const value = values.get(row.dataset.stock!);
    if (value !== undefined) row.cells[4]!.textContent = loanFor(value, loan);
  }
}

function newRow({ symbol, name }: Stock): HTMLTableRowElement {
  const row = document.createElement("tr");
  row.dataset.stock = symbol;
  const head = document.createElement("th");
  head.scope = "row";
  head.append(symbol, " ", Object.assign(document.createElement("span"), { textContent: name }));
  row.append(head);
  for (const side of ["One share", "Shares", "SplitProof", "Loan"]) {
    const cell = row.insertCell();
    cell.dataset.side = side;
    cell.textContent = "…";
  }
  return row;
}

/** Reads some tokens from testnet, and writes down what it finds. */
async function read(symbols: readonly string[]) {
  const { STOCKS, fromRegistry, fromSplitProof, shares } = await import("./stocks.ts");
  const at = symbols.map((symbol) => STOCKS.findIndex((stock) => stock.symbol === symbol));
  const [counts, found] = await Promise.all([fromRegistry(), fromSplitProof(at.map((index) => STOCKS[index]!))]);
  for (const [index, symbol] of symbols.entries()) {
    const value = found[index]?.dollars ?? null;
    values.set(symbol, value);
    const { cells } = rows.querySelector<HTMLTableRowElement>(`[data-stock=${symbol}]`)!;
    for (const [cell, text] of tokenWords(shares(counts[at[index]!]!.now), value).entries()) cells[cell + 1]!.textContent = text;
  }
  renderSizes();
  const times = found.flatMap((value) => value?.time ?? []);
  if (times.length) $("today-from").textContent = todayFrom(1_000 * Math.max(...times), Date.now());
}

/** The rest of the 47, once somebody asks for them. */
let all: Promise<void> | undefined;
function showAll(): Promise<void> {
  return (all ??= (async () => {
    $("tokens-all").hidden = true;
    const { STOCKS } = await import("./stocks.ts");
    const missing = STOCKS.filter(({ symbol }) => !rows.querySelector(`[data-stock=${symbol}]`));
    rows.append(...missing.map(newRow));
    void read(missing.map(({ symbol }) => symbol)).catch((error) => console.warn(error));
  })());
}

async function search() {
  const asked = $<HTMLInputElement>("tokens-find").value.trim().toLowerCase();
  if (asked) await showAll();
  let shown = 0;
  for (const row of rows.rows) {
    row.hidden = !row.cells[0]!.textContent!.toLowerCase().includes(asked);
    if (!row.hidden) shown++;
  }
  $("tokens-none").hidden = shown > 0;
}

/** Starts this part of the page, and reads the first tokens. */
export async function openPool() {
  for (const name of ["sizes", "falls"]) $(name).addEventListener("change", renderSizes);
  $("tokens-all").addEventListener("click", () => void showAll());
  $("tokens-find").addEventListener("input", () => void search());
  await read([...rows.rows].map((row) => row.dataset.stock!));
}
