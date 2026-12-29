import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import type { Case, Receipt, Row, Side } from "./fund.ts";
import fundRecorded from "./fund-recorded.json";
import {
  ANSWERS,
  CASE,
  CRASHED,
  DOING,
  NO_RECEIPT,
  ROW,
  RESULTS,
  ROWS,
  STEPS,
  checked,
  count,
  day,
  drawing,
  fresh,
  kept,
  land,
  named,
  nightWords,
  reached,
  sentence,
  short,
  splitReceipts,
  tally,
  type Found,
  type Result,
  type Run,
  type Shown,
  type Step,
} from "./home-words.ts";
import { lastNight, type Night } from "./night.ts";
import splits from "./recorded.json";
import type { Answer } from "./stage.ts";

const EXPLORER = "https://stellar.expert/explorer";
/** Pace of a run that is played again, in milliseconds per step. */
const PACE = 1_300;
/** How long the dividend takes to move, in milliseconds. */
const MOVE = 1_000;
/** After this long without a step, the page says that it is still trying. In milliseconds. */
const SLOW = 25_000;
/** What the files say, with the names of the sides. */
const recorded = fundRecorded as Run & typeof fundRecorded & { cases: Record<Case, Receipt[]> };
const RECORDED: Run = recorded;
const recordedOn = (date: string) => `Recorded on Stellar testnet on ${day(date)}.`;
const RECORDED_ON = recordedOn(recorded.date);
const SIDES: readonly Side[] = ["plain", "vault"];
/** The code that talks to testnet is large, so it comes after the page is on screen. */
const fund = () => import("./fund.ts");

const FAILED = "Stellar testnet is slow or out of reach.";
const AGAIN = "Nothing is lost. A new run starts with new test accounts.";
const TRYING = "Testnet is slow right now. Still trying…";

const state = {
  /** The recorded run, until the visitor starts one. */
  run: RECORDED,
  live: false,
  /** The last step that is done, or none at the start. The page opens at the end. */
  step: "compare" as Step | null,
  /** Sending a run to testnet, or only playing one again. */
  busy: "" as "" | "live" | "replay",
  slow: false,
  failed: false,
  case: "dividend" as Shown,
};

/** One of the four days: recorded, or the visitor's own. The split has a page where it runs. */
type Day = { receipts: Record<Side, Receipt[]>; say: string; from: string; button: string; busy: boolean };
const bothSides = (list: readonly Receipt[], one: Case): Day["receipts"] => ({
  plain: named(list, "plain", ANSWERS[one].plain),
  vault: named(list, "vault", ANSWERS[one].vault),
});
const recordedDay = (one: Shown, receipts: Day["receipts"], date = recorded.date): Day => ({
  receipts,
  say: CASE[one],
  from: recordedOn(date),
  button: one === "crash" ? "Run the first minute on testnet" : "Run it on testnet",
  busy: false,
});
const { liquidation } = recorded;
const { frames } = splits.runs["count-first"];
const days: Record<Shown, Day> = {
  dividend: recordedDay("dividend", bothSides(recorded.cases.dividend, "dividend")),
  crash: recordedDay("crash", bothSides(liquidation.receipts, "crash"), liquidation.date),
  mismatch: recordedDay("mismatch", bothSides(recorded.cases.mismatch, "mismatch")),
  split: recordedDay(
    "split",
    { plain: splitReceipts(frames, "plain"), vault: splitReceipts(frames, "vault") },
    splits.date,
  ),
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const inside = (side: Side, what: string) => $(side).querySelector<HTMLElement>(what)!;
const wait = (time: number) => new Promise((done) => setTimeout(done, time));
const still = matchMedia("(prefers-reduced-motion: reduce)");

function setText(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}

/** Calls `late` when too long goes by between two steps, and starts counting again at each one. */
function watch(late: () => void) {
  let timer = setTimeout(late, SLOW);
  return {
    step() {
      clearTimeout(timer);
      timer = setTimeout(late, SLOW);
    },
    stop: () => clearTimeout(timer),
  };
}

/* The two loans */

function render() {
  const { run, step, busy, failed } = state;
  const at = step ? STEPS.indexOf(step) : -1;
  for (const side of SIDES) {
    const { number, unit } = tally(side, step, run);
    setText(inside(side, "[data-field=number]"), number);
    setText(inside(side, "[data-field=unit]"), unit);
    $(side).classList.toggle("paid", at >= 1);
    inside(side, ".scene").setAttribute("aria-label", drawing(side, step));
  }
  setText($("more"), `+${count(kept(run))}`);
  $("more").hidden = at < 1;

  const next = STEPS[at + 1];
  const now = busy === "live" && next ? DOING[next] : sentence(step, run);
  setText($("say"), failed ? FAILED : now);
  setText($("origin"), origin());
  setText($("go-text"), busy === "live" ? "Working…" : failed ? "Try again" : "Pay the dividend");
  $<HTMLButtonElement>("go").disabled = Boolean(busy);
  $<HTMLButtonElement>("again").disabled = Boolean(busy) || failed;
  for (const [index, bar] of [...$("steps").children].entries()) {
    bar.classList.toggle("done", index <= at);
    if (index === at) bar.setAttribute("aria-current", "step");
    else bar.removeAttribute("aria-current");
  }
  renderReceipts();
}

/** Where the numbers on screen come from. */
function origin(): string {
  const { live, busy, failed, slow } = state;
  if (failed) return AGAIN;
  if (busy === "live") return slow ? TRYING : "Live on Stellar testnet. It takes about a minute.";
  return live ? "Your run, on Stellar testnet." : `${RECORDED_ON} Your own run needs no wallet.`;
}

/** The dividend moves once: into the pool's insurance fund, or into the vault. */
function pay() {
  if (still.matches) return;
  for (const side of SIDES) {
    const strip = inside(side, ".strip");
    const above = strip.getBoundingClientRect().height + 2;
    const block = inside(side, ".block").getBoundingClientRect().top;
    // On top of the shares, where the dividend belongs. On the right it stays there.
    const top = side === "plain" ? block - above - strip.getBoundingClientRect().top : 0;
    const y = (to: number) => `translateY(${to}px)`;
    strip.animate(
      [
        { transform: y(top - 2 * above), opacity: 0 },
        { transform: y(top), opacity: 1, offset: 0.35, easing: "ease-in-out" },
        { transform: y(0), opacity: 1 },
      ],
      { duration: MOVE, easing: "ease-out" },
    );
  }
}

/** Show that a step is done. */
function reach(step: Step | null) {
  state.step = step;
  render();
  if (step === "dividend") pay();
}

/** Play the run on screen again. It sends nothing. */
async function replay() {
  if (state.busy) return;
  state.busy = "replay";
  reach(null);
  for (const step of STEPS) {
    await wait(PACE);
    if (step === "compare") state.busy = "";
    reach(step);
  }
}

/** Take both loans through one night on testnet, with new throwaway accounts. */
async function run() {
  if (state.busy) return;
  const today = new Date().toISOString().slice(0, 10);
  Object.assign(state, { busy: "live", live: true, slow: false, failed: false });
  state.run = fresh(today, RECORDED.deposited);
  reach(null);
  const patience = watch(() => {
    state.slow = true;
    render();
  });
  try {
    for await (const landed of (await fund()).dividend()) {
      patience.step();
      state.slow = false;
      state.run = land(state.run, landed);
      const step = reached(state.run);
      if (step === state.step) render();
      else reach(step);
    }
    state.busy = "";
    reach("compare");
  } catch (error) {
    console.warn(error);
    Object.assign(state, { busy: "", failed: true });
    render();
  } finally {
    patience.stop();
  }
}

/* The results, read again from Stellar */

/** Under each number of the page: what Stellar has for it right now. */
function renderResult(one: Result, found: Found | null | "reading") {
  const note = document.querySelector<HTMLElement>(`[data-result=${one}] small`)!;
  if (found === "reading") setText(note, "Reading…");
  else if (!found) setText(note, "No answer");
  else setText(note, `On Stellar now: ${found.found}\u00a0${found.right ? "✓" : "✗"}`);
  note.className = found && found !== "reading" ? (found.right ? "right" : "wrong") : "";
}

async function checkResults() {
  const names = Object.keys(RESULTS) as Result[];
  const button = $<HTMLButtonElement>("check-go");
  button.disabled = true;
  setText($("check-say"), "Reading the pools and the accounts from Stellar testnet…");
  for (const one of names) renderResult(one, "reading");
  try {
    const { results } = await import("./results.ts");
    const answers = results(recorded);
    const found = await Promise.all(
      names.map(async (one) => {
        const answer = await answers[one].catch(() => null);
        renderResult(one, answer);
        return answer;
      }),
    );
    setText($("check-say"), checked(found));
  } catch (error) {
    console.warn(error);
    for (const one of names) renderResult(one, null);
    setText($("check-say"), FAILED);
  }
  button.disabled = false;
}

/* Receipts */

function link({ hash, name }: Receipt, about: string): HTMLAnchorElement {
  const anchor = document.createElement("a");
  const text = document.createElement("span");
  anchor.className = "receipt";
  Object.assign(anchor, { href: `${EXPLORER}/testnet/tx/${hash}`, target: "_blank", rel: "noreferrer" });
  text.textContent = name ?? short(hash);
  anchor.setAttribute("aria-label", `${text.textContent}. Receipt, ${about}`);
  anchor.append(text, " ", $("night-link").querySelector("svg")!.cloneNode(true));
  return anchor;
}

function renderReceipts() {
  const { run, live, busy } = state;
  const running = busy === "live";
  setText($("receipts-from"), live ? "From your run on Stellar testnet." : RECORDED_ON);
  const drawn = JSON.stringify([running, run.receipts]);
  const body = $("receipts");
  if (body.dataset.drawn === drawn) return;
  body.dataset.drawn = drawn;
  body.replaceChildren(...ROWS.map((row) => receiptRow(row, run, running)));
}

function receiptRow(row: Row, run: Run, running: boolean) {
  const line = document.createElement("tr");
  const title = document.createElement("th");
  title.scope = "row";
  title.textContent = ROW[row];
  line.append(title);
  for (const side of SIDES) {
    const cell = line.insertCell();
    const found = run.receipts[row]?.[side] ?? [];
    const where = side === "plain" ? "Blend alone" : "with SplitProof";
    cell.append(...found.map((one) => link(one, `${ROW[row]}, ${where}`)));
    if (found.length) continue;
    cell.className = "waiting";
    cell.textContent = running ? "Waiting" : "None";
  }
  return line;
}

/* A dividend or a crash? */

function renderCase() {
  for (const row of document.querySelectorAll<HTMLElement>("[data-case]")) {
    row.classList.toggle("on", row.dataset.case === state.case);
  }
  const { receipts, say, from, button, busy } = days[state.case];
  setText($("case-say"), say);
  setText($("case-from"), from);
  setText($("case-go"), button);
  $<HTMLButtonElement>("case-go").disabled = busy;
  $("case-go").hidden = state.case === "split";
  $("case-more").hidden = state.case !== "split";
  for (const side of SIDES) {
    const where = side === "plain" ? "Blend alone" : "with SplitProof";
    const items = receipts[side].map((one) => {
      const item = document.createElement("li");
      item.append(link(one, `${state.case}, ${where}`));
      return item;
    });
    if (!items.length) {
      const note = document.createElement("li");
      note.textContent = (side === "plain" && NO_RECEIPT[state.case]) || "Waiting";
      items.push(note);
    }
    $(`case-${side}`).replaceChildren(...items);
  }
}

/** Play the chosen day on testnet. Another one can be chosen, and run, in the meantime. */
async function runCase(one: Case) {
  const now = days[one];
  if (now.busy) return;
  const show = (change: Partial<Day>) => {
    Object.assign(now, change);
    if (state.case === one) renderCase();
  };
  const minutes = one === "dividend" ? "one or two minutes" : "about a minute";
  const live = `Live on Stellar testnet. It takes ${minutes}.`;
  show({ receipts: { plain: [], vault: [] }, say: "Opening a new pool and its loan…", from: live, button: "Working…", busy: true });
  const patience = watch(() => show({ from: TRYING }));
  const answers: Record<Side, Answer[]> = { plain: [], vault: [] };
  const found: Receipt[] = [];
  try {
    for await (const { say, receipt, answer } of (await fund()).fundDay(one)) {
      patience.step();
      found.push(receipt);
      if (answer) answers[receipt.side ?? "vault"].push(answer);
      const receipts = {
        plain: named(found, "plain", answers.plain),
        vault: named(found, "vault", answers.vault),
      };
      show({ receipts, say: `${say}.`, from: live });
    }
    const expected = SIDES.every((side) => answers[side].join() === (ANSWERS[one][side] ?? []).join());
    const done = one === "crash" ? CRASHED : CASE[one];
    const say = expected ? done : "A pool gave an unexpected answer. The receipts show each step.";
    show({ say, from: "Your run, on Stellar testnet.", button: "Run it again", busy: false });
  } catch (error) {
    console.warn(error);
    show({ say: FAILED, from: AGAIN, button: "Try again", busy: false });
  } finally {
    patience.stop();
  }
}

/** The fall draws itself again in the row that was chosen. */
function drawFall() {
  if (still.matches) return;
  const line = document.querySelector(`[data-case=${state.case}] .fall svg`);
  line?.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0)" }], {
    duration: 700,
    easing: "ease-out",
  });
}

/* The last dividend on Stellar's main network */

function renderNight(night: Omit<Night, "rate">) {
  const { when, amount, who } = nightWords(night, Date.now());
  setText($("night-when"), when);
  setText($("night-amount"), amount);
  setText($("night-who"), who);
  $<HTMLAnchorElement>("night-link").href = `${EXPLORER}/public/tx/${night.hash}`;
}

$("go").addEventListener("click", () => void run());
$("again").addEventListener("click", () => void replay());
$("case-go").addEventListener("click", () => {
  if (state.case !== "split") void runCase(state.case);
});
$("check-go").addEventListener("click", () => void checkResults());
$("cases").addEventListener("change", (event) => {
  state.case = (event.target as HTMLInputElement).value as Shown;
  renderCase();
  drawFall();
});
// The night we recorded, until Stellar answers with the last one.
renderNight({
  paid: Date.parse("2026-12-27T23:48:16Z"),
  date: "2026-12-27",
  amount: 121_124.25,
  payments: 1_021,
  hash: "2a5a62c32c8a2b3688d663199809274325fd7dcc2aa13df69c2c053efd5440d9",
});
render();
renderCase();
void lastNight().then(renderNight, (error) => console.warn(error));
void fund().catch(() => {});
