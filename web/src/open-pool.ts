// The part of the home page for whoever opens a pool: how large its loans can be, and what SplitProof says
// about each of the 47 stock and fund tokens on Stellar right now.

import { loanFor, sizeWords, stateOf, stateWords, statesWords, todayFrom, tokenWords, type Size, type State } from "./home-words.ts";
import sizes from "./loan-sizes.json";
import type { Stock } from "./stocks.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const chosen = (name: string) => Number(document.querySelector<HTMLInputElement>(`[name=${name}]:checked`)!.value);

/** What SplitProof says a token is worth, or nothing when it gives no price. */
const values = new Map<string, number | null>();
const states = new Map<string, State>();
const rows = $<HTMLTableElement>("tokens").tBodies[0]!;
/** The ones on the page from the start. The others show up once somebody asks for them. */
const FIRST = [...rows.rows].map((row) => row.dataset.stock!);
let expanded = false;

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
  for (const side of ["One share", "Shares", "SplitProof", "Loan", "Right now"]) {
    const cell = row.insertCell();
    cell.dataset.side = side;
    cell.textContent = "…";
  }
  return row;
}

/** Reads some tokens from testnet, and writes down what it finds. */
async function read(symbols: readonly string[]) {
  const { STOCKS, fromRegistry, fromSplitProof, shares, whyNot } = await import("./stocks.ts");
  const at = symbols.map((symbol) => STOCKS.findIndex((stock) => stock.symbol === symbol));
  const [counts, found] = await Promise.all([fromRegistry(), fromSplitProof(at.map((index) => STOCKS[index]!))]);
  const silent = at.filter((_, index) => !found[index]);
  const reasons = await whyNot(silent.map((index) => STOCKS[index]!));
  const now = Date.now();
  for (const [index, symbol] of symbols.entries()) {
    const value = found[index]?.dollars ?? null;
    const time = found[index] ? 1_000 * found[index].time : null;
    const state = stateOf(time, reasons[silent.indexOf(at[index]!)] ?? "open");
    values.set(symbol, value);
    states.set(symbol, state);
    const { cells } = rows.querySelector<HTMLTableRowElement>(`[data-stock=${symbol}]`)!;
    for (const [cell, text] of tokenWords(shares(counts[at[index]!]!.now), value).entries()) cells[cell + 1]!.textContent = text;
    cells[5]!.textContent = stateWords(state, time, now);
    cells[5]!.dataset.state = state;
  }
  renderSizes();
  const times = found.flatMap((value) => value?.time ?? []);
  if (times.length) $("today-from").textContent = todayFrom(1_000 * Math.max(...times), now);
  if (states.size === STOCKS.length) $("tokens-state").textContent = statesWords([...states.values()]);
}

/** The rest of the 47, for the line over the table and for whoever asks for them. */
let all: Promise<void> | undefined;
function readAll(): Promise<void> {
  return (all ??= (async () => {
    const { STOCKS } = await import("./stocks.ts");
    const missing = STOCKS.filter(({ symbol }) => !FIRST.includes(symbol));
    rows.append(...missing.map(newRow));
    arrange();
    void read(missing.map(({ symbol }) => symbol)).catch((error) => console.warn(error));
  })());
}

/** Shows the rows that somebody looks for, or the first ones, or all. */
function arrange() {
  const asked = $<HTMLInputElement>("tokens-find").value.trim().toLowerCase();
  let shown = 0;
  for (const row of rows.rows) {
    const here = asked ? row.cells[0]!.textContent!.toLowerCase().includes(asked) : expanded || FIRST.includes(row.dataset.stock!);
    row.hidden = !here;
    if (here) shown++;
  }
  $("tokens-none").hidden = shown > 0;
  $("tokens-all").hidden = expanded;
}

/** Starts this part of the page, and reads the first tokens. The others wait until somebody gets here. */
export async function openPool() {
  for (const name of ["sizes", "falls"]) $(name).addEventListener("change", renderSizes);
  $("tokens-all").addEventListener("click", () => {
    expanded = true;
    void readAll().then(arrange);
  });
  $("tokens-find").addEventListener("input", () => void readAll().then(arrange));
  await read(FIRST);
  const near = new IntersectionObserver((seen) => {
    if (!seen.some(({ isIntersecting }) => isIntersecting)) return;
    near.disconnect();
    void readAll();
  });
  near.observe($("tokens"));
}
