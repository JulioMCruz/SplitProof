// The part of the home page for whoever opens a pool: how large its loans can be, and what SplitProof says
// about each of the 47 stock and fund tokens on Stellar right now.

import { HOLD_NOW, NO_ANSWER, TODAY_FAILED, holdWords, loanFor, sizeWords, stateOf, stateWords, statesWords, todayFrom, tokenWords, type Size, type State } from "./home-words.ts";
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
let expanded = new URLSearchParams(location.search).get("tokens") === "all";
/** The columns after the name, as each cell calls itself. */
const SIDES = ["A pool can hold it", "One share", "Shares", "SplitProof", "Loan", "Right now"] as const;
const cellOf = (row: HTMLTableRowElement, side: (typeof SIDES)[number]) =>
  row.querySelector<HTMLTableCellElement>(`[data-side="${side}"]`)!;
const rowOf = (symbol: string) => rows.querySelector<HTMLTableRowElement>(`[data-stock=${symbol}]`)!;
/** The tokens that need somebody's approval on the main network. None did on December 29, 2026. */
let closed: ReadonlySet<string> = new Set();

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
    if (value !== undefined) cellOf(row, "Loan").textContent = loanFor(value, loan);
  }
}

function newRow({ symbol, name }: Stock): HTMLTableRowElement {
  const row = document.createElement("tr");
  row.dataset.stock = symbol;
  const head = document.createElement("th");
  head.scope = "row";
  head.append(symbol, " ", Object.assign(document.createElement("span"), { textContent: name }));
  row.append(head);
  for (const side of SIDES) {
    const cell = row.insertCell();
    cell.dataset.side = side;
    cell.textContent = side === SIDES[0] ? holdWords(!closed.has(symbol)) : "…";
  }
  return row;
}

/** Who can hold each real token, as Stellar's main network says right now. */
export function showHolds(symbols: readonly string[]) {
  closed = new Set(symbols);
  for (const row of rows.rows) cellOf(row, SIDES[0]).textContent = holdWords(!closed.has(row.dataset.stock!));
  $("hold-from").textContent = HOLD_NOW;
}

/** Testnet did not answer for these: what the page opened with stays, with its date, and the rest says so. */
function unanswered(symbols: readonly string[]) {
  for (const symbol of symbols) {
    for (const cell of rowOf(symbol).cells) if (cell.textContent === "…") cell.textContent = NO_ANSWER;
  }
  $("today-from").textContent = TODAY_FAILED;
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
    const row = rowOf(symbol);
    const words = tokenWords(shares(counts[at[index]!]!.now), value);
    for (const [cell, text] of words.entries()) cellOf(row, SIDES[cell + 1]!).textContent = text;
    const right = cellOf(row, "Right now");
    right.textContent = stateWords(state, time, now);
    right.dataset.state = state;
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
    const symbols = missing.map(({ symbol }) => symbol);
    void read(symbols).catch((error) => {
      console.warn(error);
      unanswered(symbols);
    });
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
  if (expanded) void readAll().then(arrange);
  const near = new IntersectionObserver((seen) => {
    if (!seen.some(({ isIntersecting }) => isIntersecting)) return;
    near.disconnect();
    void readAll();
    void import("./stocks.ts")
      .then(({ inContracts }) => inContracts())
      .then(({ closed }) => showHolds(closed), (error) => console.warn(error));
  });
  await read(FIRST).catch((error) => {
    console.warn(error);
    unanswered(FIRST);
  });
  near.observe($("tokens"));
}
