import type { Keypair } from "@stellar/stellar-sdk";
import "@fontsource-variable/manrope/wght.css";
import "./style.css";
import recorded from "./recorded.json";
import { MORE, STEPS, frame, type Frame, type Run, type Step } from "./run.ts";
import { TOKENS, drawSheet, layOut, usd } from "./sheet.ts";
import {
  EXPLORER,
  StageError,
  announce,
  borrow,
  look,
  newVisitor,
  open,
  publish,
  reopen,
  strike,
  type Answer,
  type SplitKind,
  type View,
} from "./stage.ts";

/** Seconds between the announcement and the split. SplitProof goes on hold 10 before. */
const NOTICE = 25;
/** Pace of the recorded run, in milliseconds per step. */
const PACE = 900;

/** Where a live run is. The ledger's clock brings `held` by itself, so nothing waits there. */
type Phase = "idle" | Exclude<Step, "held">;
type Pool = "plain" | "guarded";

const state = {
  phase: "idle" as Phase,
  busy: "",
  error: "",
  visitor: null as Keypair | null,
  view: null as View | null,
  seenAt: 0,
  /** The recorded run until the visitor starts one. */
  run: recorded.split as Run,
  /** How many steps of the recorded run are on screen. */
  shown: 0,
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const field = (pool: Pool, name: string) =>
  $(pool).querySelector<HTMLElement>(`[data-field=${name}]`)!;
const isSplit = () => state.run.kind === "split";
const recordedOn = new Date(`${recorded.date}T12:00:00Z`).toLocaleDateString("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
});

const NAME: Record<SplitKind, string> = {
  split: "4 for 1 split",
  reverse: "1 for 10 reverse split",
};

const UNEXPECTED = "The pools gave an unexpected answer. The run log shows what each one said.";

/** One sentence for what just happened. */
const SAY: Record<Step, (now: Frame) => string> = {
  opened: () => "Each pool lent $2,000 against the same stock, worth $4,000.",
  announced: () => `The company announced a ${NAME[state.run.kind]}.`,
  held: () => "SplitProof stopped giving a price, just before the split.",
  effective: () =>
    isSplit()
      ? "Each $400 share became four. The new price is not out yet."
      : "Ten $400 shares became one. The new price is not out yet.",
  published: ({ sharePrice }) => `The new price of a share is ${usd(sharePrice)}.`,
  struck: () => {
    const { first } = state.run;
    if (first?.plain !== "went-through" || first.guarded !== "no-price") return UNEXPECTED;
    return isSplit()
      ? "Someone tried to liquidate both loans. Only the pool without SplitProof did it."
      : "Someone asked both for $20,000 more. Only the pool without SplitProof lent it.";
  },
  reopened: ({ sharePrice }) =>
    `The contract checked the sum: ${isSplit() ? "4 shares" : "a tenth of a share"} at ${usd(sharePrice)} is still $400 a token.`,
  done: () => {
    const answer = state.run.second?.guarded;
    if (answer === "healthy-loan") return "They tried again. Refused: the loan is healthy.";
    if (answer === "not-enough-collateral") {
      return "They asked again. Refused: $4,000 of stock does not cover $22,000.";
    }
    return UNEXPECTED;
  },
  lent: ({ plain }) => {
    if (state.run.third?.guarded !== "went-through") return UNEXPECTED;
    return isSplit()
      ? `The borrower asked for ${usd(MORE)} more. Only the pool with SplitProof lent it.`
      : `Both lent ${usd(MORE)} more. Without SplitProof, ${usd(plain.debt - 4_000)} is not covered.`;
  },
};

/** What the button does in each phase, and what the page says while that runs. */
const ACTIONS: Record<
  Phase,
  { button: () => string; doing?: string; run?: () => void | Promise<void> }
> = {
  idle: {
    button: () => "Run it live",
    doing: "Creating a test account and two Blend pools",
    run: async () => {
      clearInterval(replay);
      state.shown = 1;
      render();
      const visitor = await newVisitor();
      const { hash } = await open(visitor);
      state.visitor = visitor;
      state.run = { kind: state.run.kind, frames: [], first: null, second: null, third: null };
      await next("opened", hash);
    },
  },
  opened: {
    button: () => `Announce the ${isSplit() ? "split" : "reverse split"}`,
    doing: "Announcing it on Stellar",
    run: async () => {
      await next("announced", (await announce(visitor(), state.run.kind, NOTICE)).hash);
      void countDown();
    },
  },
  announced: {
    button: () => (secondsLeft() > 0 ? `Split in ${secondsLeft()}s` : "Splitting now"),
  },
  effective: {
    button: () => "Publish the new price",
    doing: "Publishing the new price of a share",
    run: async () => {
      await next("published", (await publish(visitor())).hash);
    },
  },
  published: {
    button: () => (isSplit() ? "Try to liquidate both" : "Ask both for $20,000"),
    doing: "Trying both pools in one transaction",
    run: async () => {
      const sent = await strike(visitor());
      state.run.first = sent.value;
      await next("struck", sent.hash);
    },
  },
  struck: {
    button: () => "Check the sum",
    doing: "The contract is checking the sum",
    run: async () => {
      if (!state.view) return;
      await next("reopened", (await reopen(visitor(), state.view.scene)).hash);
    },
  },
  reopened: {
    button: () => "Try again",
    doing: "Trying both pools once more",
    run: async () => {
      const sent = await strike(visitor());
      state.run.second = sent.value;
      await next("done", sent.hash);
    },
  },
  done: {
    button: () => `Borrow ${usd(MORE)} more`,
    doing: "Asking both pools for an ordinary loan",
    run: async () => {
      const sent = await borrow(visitor(), MORE);
      state.run.third = sent.value;
      await next("lent", sent.hash);
    },
  },
  lent: {
    button: () => `See the ${isSplit() ? "reverse split" : "4 for 1 split"}`,
    run: () => restart(isSplit() ? "reverse" : "split"),
  },
};

function visitor(): Keypair {
  if (!state.visitor) throw new Error("Open the loans first.");
  return state.visitor;
}

function secondsLeft(): number {
  if (!state.view?.effectiveAt) return 0;
  const ledgerNow = state.view.now + (Date.now() - state.seenAt) / 1000;
  return Math.max(0, Math.ceil(state.view.effectiveAt - ledgerNow));
}

async function refresh() {
  state.view = await look(visitor());
  state.seenAt = Date.now();
}

/** The step's transaction already went through, so a slow read must not make it run twice. */
async function next(phase: Exclude<Phase, "idle">, hash?: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      await refresh();
      break;
    } catch (error) {
      if (attempt === 5) throw error;
      await new Promise((done) => setTimeout(done, 1_500));
    }
  }
  if (state.view) state.run.frames.push(frame(phase, state.view, hash));
  state.phase = phase;
}

/** Follow the ledger's clock until the split is in effect. */
async function countDown() {
  const { run } = state;
  const waiting = () => state.phase === "announced" && state.run === run;
  const clock = setInterval(render, 500);
  while (waiting()) {
    await new Promise((done) => setTimeout(done, 2_000));
    if (!waiting()) break;
    await refresh().catch(() => undefined);
    const { view } = state;
    // The visitor may have started over while the ledger answered.
    if (!view || !waiting()) continue;
    if (view.status === "closing" && run.frames.at(-1)?.step === "announced") {
      run.frames.push(frame("held", view));
    }
    if (view.effectiveAt && view.now >= view.effectiveAt) {
      run.frames.push(frame("effective", view));
      state.phase = "effective";
    }
  }
  clearInterval(clock);
  render();
}

let replay: ReturnType<typeof setInterval> | undefined;

/** Back to the recorded run, played once from the start. */
function restart(kind: SplitKind) {
  clearInterval(replay);
  const run = recorded[kind] as Run;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  Object.assign(state, {
    phase: "idle",
    visitor: null,
    view: null,
    error: "",
    run,
    shown: still ? run.frames.length : 1,
  });
  render();
  if (still) return;
  replay = setInterval(() => {
    state.shown++;
    if (state.shown >= run.frames.length) clearInterval(replay);
    render();
  }, PACE);
}

async function go() {
  const { run, doing } = ACTIONS[state.phase];
  if (state.busy || !run) return;
  state.error = "";
  state.busy = doing ?? "";
  render();
  try {
    await run();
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

function render() {
  const { phase, run, busy, error } = state;
  const live = phase !== "idle" || Boolean(busy) || Boolean(error);
  const frames = phase === "idle" ? run.frames.slice(0, state.shown) : run.frames;
  const now = frames.at(-1);
  if (!now) return;

  setText($("mode"), live ? "Live on testnet" : "Recorded run");
  setText($("over"), live ? "Start over" : "Replay");
  $<HTMLButtonElement>("over").disabled = Boolean(busy);

  // While a transaction runs, or after it failed, the step is the one that comes next.
  const at = STEPS.indexOf(now.step) + 1;
  const step = busy || error ? (phase === "idle" ? 1 : at + 1) : at;
  const finished = !busy && !error && now.step === "lent";
  setText($("step"), `Step ${step} of ${STEPS.length}${finished ? " · Finished" : ""}`);
  setText($("say"), busy ? `${busy}…` : error || SAY[now.step](now));

  const { button, run: act } = ACTIONS[phase];
  $<HTMLButtonElement>("go").disabled = Boolean(busy) || !act;
  setText($("go"), busy ? "Working…" : error ? "Try again" : button());

  $<HTMLFieldSetElement>("kinds").disabled = live && phase !== "lent";
  for (const input of document.querySelectorAll<HTMLInputElement>("#kinds input")) {
    input.checked = input.value === run.kind;
  }
  setText($("loan"), usd(run.frames[0]?.plain.debt ?? 0));
  setText($("share"), usd(now.sharePrice));

  renderPool("plain", now);
  renderPool("guarded", now);
  renderLog(live);
}

const since = (step: Step, now: Frame) => STEPS.indexOf(now.step) >= STEPS.indexOf(step);
const isWrong = (value: number | null) => value !== null && Math.abs(value - 4_000) > 40;

function renderPool(pool: Pool, now: Frame) {
  const { value } = now[pool];
  const real = Math.round(TOKENS * now.sharesPerToken);
  const counted = pool === "plain" ? TOKENS : real;
  drawSheet(field(pool, "sheet"), state.run.kind, now, pool);

  let count = `${counted} of ${real} ${real === 1 ? "share" : "shares"} counted`;
  if (counted > real) count = `${counted} shares counted, ${counted - real} do not exist`;
  setText(field(pool, "count"), value === null ? "Waiting for a price" : count);
  setText(field(pool, "value"), value === null ? "On hold" : usd(value));
  setText(
    field(pool, "sum"),
    value === null ? "No price given" : `${counted} × ${usd(now.sharePrice)} = ${usd(value)}`,
  );

  const [verdict, wrong] = verdictFor(pool, now);
  setText(field(pool, "verdict"), verdict);
  field(pool, "verdict").classList.toggle("wrong", wrong);
}

/** What the pool does with its number, and whether that is a mistake. */
function verdictFor(pool: Pool, now: Frame): [string, boolean] {
  const { value } = now[pool];
  if (value === null) return ["Nobody can borrow or liquidate.", false];
  if (since("struck", now) && state.run.first?.[pool] === "went-through") {
    return [
      isSplit() ? "Sells the stock of a healthy loan." : "Lends on shares that do not exist.",
      true,
    ];
  }
  if (isWrong(value)) return ["Uses the wrong share count.", true];
  return [since("reopened", now) ? "Keeps the loan safe." : "Loan is healthy.", false];
}

const TITLE: Record<Step, () => string> = {
  opened: () => "Both loans open",
  announced: () => "Split announced",
  held: () => "SplitProof goes on hold",
  effective: () => "Split takes effect",
  published: () => "New share price published",
  struck: () => (isSplit() ? "Someone tries to liquidate" : "Someone asks for $20,000 more"),
  reopened: () => "SplitProof checks the sum",
  done: () => "They try again",
  lent: () => `The borrower asks for ${usd(MORE)} more`,
};

const REFUSED: Partial<Record<Answer, string>> = {
  "no-price": "Refused, no price",
  "healthy-loan": "Refused, the loan is healthy",
  "not-enough-collateral": "Refused, not enough stock",
  "in-liquidation": "Refused, in liquidation",
};

function said(pool: Pool, one: Frame): string {
  const { first, second, third } = state.run;
  const outcome = { struck: first, done: second, lent: third }[one.step as string];
  const answer = outcome?.[pool];
  if (answer === "went-through") {
    if (one.step === "lent") return `Lent ${usd(MORE)}`;
    return isSplit() ? "Liquidation started" : "Lent $20,000";
  }
  if (answer && pool === "plain" && one.step === "done" && isSplit()) {
    return "Already in liquidation";
  }
  if (answer) return REFUSED[answer] ?? "Refused";
  const { value } = one[pool];
  return value === null ? "No price" : usd(value);
}

/** Every step as a row. The recorded run is there from the start. */
function renderLog(live: boolean) {
  const { kind } = state.run;
  const frames = live && state.phase === "idle" ? [] : state.run.frames;
  setText(
    $("origin"),
    live
      ? "Your run, on Stellar testnet."
      : `Recorded on Stellar testnet on ${recordedOn}. Yours takes a minute and needs no wallet.`,
  );
  const list = $("list");
  const drawn = `${kind} ${live} ${frames.length}`;
  if (list.dataset.drawn === drawn) return;
  list.dataset.drawn = drawn;
  list.replaceChildren(...STEPS.map((step, index) => row(step, index, frames[index])));
}

function row(step: Step, index: number, one: Frame | undefined): HTMLTableRowElement {
  const line = document.createElement("tr");
  const title = document.createElement("th");
  const number = document.createElement("span");
  number.textContent = String(index + 1).padStart(2, "0");
  title.scope = "row";
  title.append(number, TITLE[step]());
  line.append(title);
  for (const pool of ["plain", "guarded"] as const) {
    const cell = line.insertCell();
    cell.dataset.label = pool === "plain" ? "Without SplitProof" : "With SplitProof";
    if (one) cell.textContent = said(pool, one);
  }
  const proof = line.insertCell();
  if (one?.hash) {
    const link = document.createElement("a");
    link.href = `${EXPLORER}/tx/${one.hash}`;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = "View receipt";
    link.setAttribute("aria-label", `View receipt: ${TITLE[step]()}`);
    proof.append(link);
  } else proof.textContent = one ? "By the clock" : "Pending";
  return line;
}

function setText(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}

layOut(field("plain", "sheet"));
layOut(field("guarded", "sheet"));
$("go").addEventListener("click", go);
$("over").addEventListener("click", () => restart(state.run.kind));
$("kinds").addEventListener("change", (event) => {
  restart((event.target as HTMLInputElement).value as SplitKind);
});
$("copy").addEventListener("click", async () => {
  const done = await navigator.clipboard.writeText($("command").textContent ?? "").then(
    () => true,
    () => false,
  );
  setText($("copy"), done ? "Copied" : "Select the text to copy it");
  setTimeout(() => setText($("copy"), "Copy command"), 2_000);
});
restart("split");
