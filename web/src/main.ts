import "@fontsource-variable/manrope/wght.css";
import "./style.css";
import "./workspace.css";
import recorded from "./recorded.json";
import { erred, frame, real, settled, since, stepsOf, take, type Frame, type Run, type Step } from "./run.ts";
import { drawSheet, layOut, misses } from "./sheet.ts";
import {
  EXPLORER,
  StageError,
  TOKENS,
  ensureFunded,
  look,
  newVisitor,
  patiently,
  type Pool,
  type Scene,
  type Story,
  type Visitor,
} from "./stage.ts";
import deployment from "../../deployments/testnet.json";
import { borrow } from "./borrow.ts";
import { commands, lends, livePool } from "./pool.ts";
import { LIVE, STOCKS, fromRegistry, fromSplitProof, isOne, shares } from "./stocks.ts";
import { connectWallet, disconnectWallet, short } from "./wallet.ts";
import { HOW, NAME, TITLE, ending, price, said, sentence, usd } from "./words.ts";

/** Pace of the recorded run, in milliseconds per step. */
const PACE = 1_100;
const RECORDED = recorded.runs as Record<Story, Run>;
/** The page opens with the mistake that costs the most. */
const ORDER: readonly Story[] = ["count-first", "price-first", "crash"];
const FIRST = ORDER[0]!;

const state = {
  /** The last step of a live run, or none while the recorded one is on screen. */
  step: null as Step | null,
  busy: "",
  /** Waiting for the visitor to choose an account in their wallet. */
  connecting: false,
  error: "",
  /** Something to say that is not about a step, such as what the wallet answered. */
  note: "",
  /** The visitor's own account, when they chose to use it. */
  wallet: null as Visitor | null,
  visitor: null as Visitor | null,
  scene: undefined as Scene | undefined,
  /** A step that Stellar confirmed and the page has not read yet. */
  landed: null as Awaited<ReturnType<typeof take>> | null,
  /** The recorded run until the visitor starts one. */
  run: RECORDED[FIRST],
  /** How many steps of the recorded run are on screen. It opens on how it ended. */
  shown: RECORDED[FIRST].frames.length,
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const field = (pool: Pool, name: string) =>
  $(pool).querySelector<HTMLElement>(`[data-field=${name}]`)!;
/** The words of the story on screen. */
const say = (priceFirst: string, countFirst: string, crash: string) =>
  ({ "price-first": priceFirst, "count-first": countFirst, crash })[state.run.story];
const steps = () => stepsOf(state.run.story);
const recordedOn = new Date(`${recorded.date}T12:00:00Z`).toLocaleDateString("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
});

/** The step after a given one, or none at the end. */
const after = (step: Step | null) => steps()[step ? steps().indexOf(step) + 1 : 0];

/** What the button says before each step, and what the page says while it runs. */
const ACTIONS: Record<Step, { button: () => string; doing: () => string }> = {
  opened: { button: () => "Run it live", doing: () => "Setting up two Blend pools" },
  announced: { button: () => "Announce the split", doing: () => "Announcing it on Stellar" },
  changed: {
    button: () => say("Change the price", "Change the share count", "Crash the stock"),
    doing: () =>
      say("Changing the price", "Changing the share count", "Publishing the price after the crash"),
  },
  struck: {
    button: () => say("Try to liquidate both", "Ask both for $20,000", "Try to liquidate both"),
    doing: () => "Trying both pools in one transaction",
  },
  followed: {
    button: () => say("Change the share count", "Change the price", "Let it fall further"),
    doing: () => say("Changing the share count", "Changing the price", "Publishing a lower price"),
  },
  reopened: { button: () => "Check the sum", doing: () => "The contract is checking the sum" },
  retried: { button: () => "Try again", doing: () => "Trying both pools once more" },
  lent: { button: () => "Borrow $500 more", doing: () => "Asking both pools for an ordinary loan" },
};

const usesWallet = () => state.visitor !== null && state.visitor === state.wallet;

/** Take the next step, or read again what the last one left. */
async function advance(step: Step) {
  if (step === "opened" && !state.landed) {
    clearInterval(replay);
    state.shown = 1;
    render();
    state.visitor = state.wallet ?? (await newVisitor());
    if (state.wallet) await ensureFunded(state.wallet);
  }
  const { visitor, run } = state;
  if (!visitor) throw new Error("Open the loans first.");
  // A step's transaction went through before its reading, so a slow read must not send it twice.
  state.landed ??= await take(step, visitor, run.story, state.scene);
  const view = await patiently(() => look(visitor));
  state.scene = view.scene;
  if (step === "opened") state.run = { story: run.story, frames: [] };
  state.run.frames.push(frame(step, view, state.landed));
  state.step = step;
  state.landed = null;
}

let replay: ReturnType<typeof setInterval> | undefined;

/** Back to the recorded run: how it ended, or every step from the start. */
function restart(story: Story, play = false) {
  clearInterval(replay);
  const run = RECORDED[story];
  Object.assign(state, {
    step: null,
    visitor: null,
    scene: undefined,
    landed: null,
    error: "",
    note: "",
    run,
    shown: play ? 1 : run.frames.length,
  });
  render();
  if (!play) return;
  replay = setInterval(() => {
    state.shown++;
    if (state.shown >= run.frames.length) clearInterval(replay);
    render();
  }, PACE);
}

async function go() {
  if (state.busy || state.connecting) return;
  const step = after(state.step);
  if (!step) return restart(ORDER[(ORDER.indexOf(state.run.story) + 1) % ORDER.length]!);
  state.error = "";
  state.note = "";
  const signs = state.step ? usesWallet() : state.wallet;
  const { doing } = ACTIONS[step];
  if (state.landed) state.busy = "Reading the pools again…";
  else state.busy = `${doing()}${signs ? ". Confirm it in Varial" : ""}…`;
  render();
  try {
    await advance(step);
  } catch (error) {
    state.error =
      error instanceof StageError
        ? error.message
        : "Could not reach Stellar testnet. Check the connection and try again.";
  } finally {
    state.busy = "";
    render();
  }
}

/** Use the visitor's own account from now on, or go back to throwaway ones. */
async function toggleWallet() {
  if (state.busy || state.connecting) return;
  const leaving = Boolean(state.wallet);
  if (!leaving && !state.step) {
    // Whoever connects is about to sign the run, so the page goes back to its first step.
    clearInterval(replay);
    state.shown = 1;
  }
  state.note = leaving ? "" : "Asking Varial for your account…";
  state.connecting = true;
  render();
  try {
    if (leaving) {
      state.wallet = null;
      await disconnectWallet();
    } else {
      state.wallet = await connectWallet();
      state.note =
        "Connected. Run it live and confirm each step in Varial. Your address will show on public receipts.";
    }
  } catch (error) {
    state.note = error instanceof StageError ? error.message : "Varial did not answer. Try again.";
    if (!state.step) state.shown = state.run.frames.length;
  } finally {
    state.connecting = false;
    render();
  }
}

function render() {
  const { run, busy, connecting, error, note, wallet } = state;
  const live = Boolean(state.step || busy || error);
  const now = (state.step ? run.frames : run.frames.slice(0, state.shown)).at(-1);
  if (!now) return;
  const next = after(state.step);

  setText($("mode"), live ? "Live on testnet" : "Recorded run");
  setText($("over"), live ? "Start over" : "See how it happened");
  $<HTMLButtonElement>("over").disabled = Boolean(busy);

  // While a transaction runs, or after it failed, the step is the one that comes next.
  const at = steps().indexOf((busy || error) && next ? next : now.step) + 1;
  const place = `Step ${at} of ${steps().length}${live && !next ? " · Finished" : ""}`;
  setText($("step"), note ? "Your wallet" : place);
  setText($("say"), busy || error || note || sentence(now, run));

  setText($("signer"), wallet ? "Disconnect" : "Use my wallet");
  setText($("account"), wallet ? short(wallet.address) : "");
  const running = Boolean(busy) || connecting || Boolean(state.step && next);
  $<HTMLButtonElement>("wallet").disabled = running;

  $<HTMLButtonElement>("go").disabled = Boolean(busy) || connecting;
  const button = next ? ACTIONS[next].button() : "See the next case";
  setText($("go"), busy ? "Working…" : error ? "Try again" : button);

  $<HTMLFieldSetElement>("stories").disabled = running || Boolean(error);
  for (const input of document.querySelectorAll<HTMLInputElement>("#stories input")) {
    input.checked = input.value === run.story;
  }
  const event = say("split", "split", "crash");
  setText($("title"), `One stock ${event}. Two\u00a0outcomes.`);
  setText($("share"), price(now.sharePrice));
  setText($("token"), String(now.sharesPerToken));

  renderPool("careful", now);
  renderPool("guarded", now);
  renderLog(live);
}

function renderPool(pool: Pool, now: Frame) {
  const { value } = now[pool];
  const { story } = state.run;
  const counted = TOKENS * now.sharesPerToken;
  const { shares } = real(now, story);
  for (const name of document.querySelectorAll(`[data-name=${pool}]`)) {
    setText(name as HTMLElement, NAME[pool](story));
  }
  setText(field(pool, "how"), HOW[pool](story));
  drawSheet(field(pool, "sheet"), now, pool, state.run);
  renderProof(pool, now);

  if (settled(pool, now, story)) {
    const { wrong, amount, unit, count, sum, verdict } = ending(pool, now, state.run);
    return write(pool, { count, value: amount, unit, sum, verdict }, wrong);
  }

  const off = value === null ? 0 : misses(value, now, story);
  let count = `${counted} of ${shares} shares counted`;
  if (off > 0) count = `Counts ${counted} shares at a price that fits ${TOKENS}`;
  const [verdict, wrong] = verdictFor(pool, now, off);
  const sum = `${counted} × ${price(now.sharePrice)} = ${usd(value ?? 0)}`;
  const text =
    value === null
      ? {
          count: say(
            "Waiting for numbers that match",
            "Waiting for numbers that match",
            "The value jumped more than 20%",
          ),
          value: "On hold",
          sum: "No price given",
        }
      : { count, value: usd(value), sum };
  write(pool, { ...text, unit: "", verdict }, wrong);
}

/** The transaction behind what the pool says: its mistake, or the last thing it did right. */
function renderProof(pool: Pool, now: Frame) {
  const done = state.run.frames.slice(0, state.run.frames.indexOf(now) + 1);
  const answered = done.filter(({ outcome }) => outcome?.[pool] === "went-through");
  const proof = pool === "careful" ? answered[0] : answered.at(-1);
  const link = field(pool, "proof") as HTMLAnchorElement;
  link.hidden = !proof;
  if (!proof) return;
  link.href = `${EXPLORER}/tx/${proof.hash}`;
  setText(link, `See it on Stellar: ${said(pool, proof, state.run).toLowerCase()}`);
}

function write(pool: Pool, text: Record<string, string>, wrong: boolean) {
  for (const [name, words] of Object.entries(text)) setText(field(pool, name), words);
  field(pool, "verdict").classList.toggle("wrong", wrong);
}

/** What the pool does with its number, and whether that is a mistake. */
function verdictFor(pool: Pool, now: Frame, off: number): [string, boolean] {
  const { story } = state.run;
  if (story === "crash") {
    if (now[pool].value === null) return ["Stopped. Nobody can liquidate.", true];
    if (since("struck", now)) return ["Liquidation started.", false];
    return [since("changed", now) ? "The loan can be liquidated." : "Loan is healthy.", false];
  }
  if (now[pool].value === null) return ["Safe. Nobody can borrow or liquidate yet.", false];
  if (since("struck", now) && erred(pool, state.run)) {
    const owed = `Lent ${usd(now[pool].debt)}. The stock is worth ${usd(real(now, story).value)}.`;
    return [story === "price-first" ? "Liquidating a healthy loan." : owed, true];
  }
  if (off < 0) return ["Misses 70 of the 80 shares.", true];
  if (off > 0) return ["Would lend on stock that does not exist.", true];
  return ["Loan is healthy.", false];
}

/** Every step as a row. The recorded run is there from the start. */
function renderLog(live: boolean) {
  const { story } = state.run;
  const frames = live && !state.step ? [] : state.run.frames;
  setText(
    $("origin"),
    live
      ? `Your run, on Stellar testnet${usesWallet() && state.visitor ? `, signed by ${short(state.visitor.address)}` : ""}.`
      : `Recorded on Stellar testnet on ${recordedOn}. ${state.wallet ? `Yours asks you to sign ${steps().length} times.` : "Yours takes a minute and needs no wallet."}`,
  );
  const list = $("list");
  const drawn = `${story} ${live} ${frames.length}`;
  if (list.dataset.drawn === drawn) return;
  list.dataset.drawn = drawn;
  list.replaceChildren(...steps().map((step, index) => row(step, index, frames[index])));
}

function row(step: Step, index: number, one: Frame | undefined): HTMLTableRowElement {
  const line = document.createElement("tr");
  const title = document.createElement("th");
  const number = document.createElement("span");
  const name = TITLE[step](state.run.story);
  number.textContent = String(index + 1).padStart(2, "0");
  title.scope = "row";
  title.append(number, name);
  line.append(title);
  for (const pool of ["careful", "guarded"] as const) {
    const cell = line.insertCell();
    cell.dataset.label = NAME[pool](state.run.story);
    if (one) cell.textContent = said(pool, one, state.run);
  }
  const proof = line.insertCell();
  if (one) {
    const link = document.createElement("a");
    link.href = `${EXPLORER}/tx/${one.hash}`;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = "View receipt";
    link.setAttribute("aria-label", `View receipt: ${name}`);
    proof.append(link);
  } else proof.textContent = "Pending";
  return line;
}

/** The stocks whose tokens stopped standing for one share, and what SplitProof says one is worth. */
async function showStocks() {
  const counts = await fromRegistry().catch(() => null);
  if (!counts) {
    setText($("stocks-say"), "The registry on Stellar testnet did not answer. Reload to try again.");
    return;
  }
  const rows = STOCKS.map((stock, index) => ({ ...stock, ...counts[index]! }));
  const moved = rows.filter((row) => !isOne(row)).sort((a, b) => (a.now < b.now ? 1 : -1));
  const grown = moved.filter((row) => shares(row.now) < 1.1);
  const most = Math.max(...grown.map((row) => 100 * (shares(row.now) - 1))).toFixed(1);
  setText(
    $("stocks-say"),
    `${rows.length} stock tokens from Robinhood Chain are on Stellar, as assets that do not say how many shares they stand for. SanDisk's became 8 shares in its split. Another ${grown.length} grew by up to ${most}% with reinvested dividends. SplitProof on testnet knows each count, so it can say what a whole token is worth.`,
  );
  const cells = moved.map((row) => {
    const [item, name, symbol, value] = ["li", "span", "b", "span"].map(create);
    symbol!.textContent = row.symbol;
    const count = shares(row.now).toLocaleString("en-US", { maximumFractionDigits: 4 });
    name!.append(symbol!, ` ${count} shares`);
    item!.append(name!, value!);
    return { item: item!, value: value! };
  });
  $("stocks").replaceChildren(...cells.map(({ item }) => item));

  const values = await fromSplitProof(moved).catch(() => []);
  cells.forEach(({ value }, index) => {
    const answer = values[index];
    value.textContent = answer ? usd(answer.dollars) : "no price";
  });
  const times = values.flatMap((answer) => answer?.time ?? []);
  setText(
    $("checked"),
    times.length
      ? `Value of one token, ${moment(Math.max(...times))}`
      : "SplitProof gives no price older than a day",
  );
}

/** The pool that stays open, at the price of now. */
async function showPool() {
  $<HTMLAnchorElement>("pool-link").href = `${EXPLORER}/contract/${LIVE.pool}`;
  const pool = await livePool().catch(() => null);
  if (!pool) return setText($("pool-read"), "Stellar testnet did not answer. Reload to try again.");
  const { count, token, dollar, collateral, debt } = pool;
  const show = (name: string, value: string) =>
    setText(document.querySelector<HTMLElement>(`[data-live=${name}]`)!, value);
  show("count", String(count));
  show("dollar", dollar === null ? "No price" : `$${dollar.toFixed(4)}`);
  show("debt", price(debt));
  setText($("backed"), `Blend, against ${collateral.toFixed(0)} token`);
  if (token === null) {
    for (const name of ["share", "token", "limit"]) show(name, "On hold");
    setText($("pool-read"), "SplitProof gives no price right now, so the pool waits");
    setText($("command"), "SplitProof gives no price for SNDK right now. Reload later.");
    return;
  }
  show("share", price(token / count));
  show("token", price(token));
  show("limit", price(lends(token)));
  setText($("alone"), `Blend. Counting one share, ${price(lends(token / count))}`);
  setText($("pool-read"), `Price of ${moment(pool.time)}`);
  setText($("command"), commands(deployment.wasm.splitproof_oracle, count, token));
  const button = $<HTMLButtonElement>("borrow");
  button.addEventListener("click", () => void takeLoan(button, token));
  button.disabled = false;
}

/** A whole loan in the live pool, step by step. */
async function takeLoan(button: HTMLButtonElement, token: number) {
  const list = $("loan");
  const line = (text: string, hash?: string) => {
    const item = create("li");
    item.textContent = text;
    if (hash) {
      const link = document.createElement("a");
      Object.assign(link, { href: `${EXPLORER}/tx/${hash}`, target: "_blank", rel: "noreferrer" });
      link.textContent = "View receipt";
      item.append(" ", link);
    }
    return item;
  };
  button.disabled = true;
  const wait = line("Making a test account and buying one SNDK token. This takes half a minute…");
  list.replaceChildren(wait);
  try {
    for await (const { say, hash } of borrow(token, 100)) {
      wait.before(line(`${say}.`, hash));
      setText(wait, "Next step…");
    }
    wait.remove();
  } catch {
    setText(wait, "Stellar testnet did not take this step. Try again in a moment.");
  } finally {
    setText(button, "Borrow again");
    button.disabled = false;
  }
}

const moment = (seconds: number) =>
  new Date(seconds * 1_000).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" });
const create = (tag: string) => document.createElement(tag);

function setText(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}

layOut(field("careful", "sheet"));
layOut(field("guarded", "sheet"));
$("go").addEventListener("click", go);
$("over").addEventListener("click", () => restart(state.run.story, !state.step));
$("wallet").addEventListener("click", toggleWallet);
$("stories").addEventListener("change", (event) => {
  restart((event.target as HTMLInputElement).value as Story);
});
$("copy").addEventListener("click", async () => {
  const done = await navigator.clipboard.writeText($("command").textContent ?? "").then(
    () => true,
    () => false,
  );
  setText($("copy"), done ? "Copied" : "Select the text to copy it");
  setTimeout(() => setText($("copy"), "Copy commands"), 2_000);
});
restart(FIRST);
void showStocks();
void showPool();
