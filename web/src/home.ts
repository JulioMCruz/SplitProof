import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import type { Case, Contracts, Receipt, Side } from "./fund.ts";
import fundRecorded from "./fund-recorded.json";
import {
  ANSWERS,
  CASE,
  CRASHED,
  DOING,
  DOING_DAY,
  NOTE,
  NO_RECEIPT,
  RESULTS,
  STEP,
  STEPS,
  TODAY,
  balances,
  checked,
  day,
  fresh,
  freshDay,
  goOn,
  land,
  lines,
  linesDay,
  loanStep,
  named,
  nightWords,
  reached,
  reachedDay,
  short,
  splitReceipts,
  todayFrom,
  tokenWords,
  viewDay,
  viewNight,
  viewSolo,
  whyDay,
  type Found,
  type Large,
  type Line,
  type Result,
  type Run,
  type Shown,
  type Step,
  type Story,
  type View,
} from "./home-words.ts";
import { lastNight, type Night } from "./night.ts";
import splits from "./recorded.json";
import solo from "./vault-alone-recorded.json";
import type { Answer } from "./stage.ts";

const EXPLORER = "https://stellar.expert/explorer";
/** Pace of a run that is played again, in milliseconds per step. */
const PACE = 1_300;
/** How long the dividend takes to move, in milliseconds. */
const MOVE = 1_000;
/** After this long without a step, the page says that it is still trying. In milliseconds. */
const SLOW = 25_000;
/** What the files say, with the names of the sides. */
const recorded = fundRecorded as unknown as Run &
  typeof fundRecorded & { alone: { receipts: Receipt[] }; cases: Record<Case, Receipt[]>; whole: Large & { contracts: Contracts } };
const recordedOn = (date: string) => `Recorded on Stellar testnet on ${day(date)}.`;
/** The same when the two sides are from different days. */
const recordedApart = (vault: string, plain: string) =>
  `Recorded on Stellar testnet: with SplitProof on ${day(vault, false)}, and Blend alone on ${day(plain)}.`;
const SIDES: readonly Side[] = ["plain", "vault"];
/** The three loans at the top. The one with the vault alone is always the recorded one. */
type Loan = Side | "solo";
/** The code that talks to testnet is large, so it comes after the page is on screen. */
const fund = () => import("./fund.ts");

const FAILED = "Stellar testnet is slow or out of reach.";
const AGAIN = "Nothing is lost. A new run starts with new test accounts.";
const TRYING = "Testnet is slow right now. Still trying…";
const UNEXPECTED = "A pool gave an unexpected answer. The receipts show each step.";

/** The recorded runs, until the visitor starts one. */
const runs: { large: Large; night: Run } = { large: recorded.whole, night: recorded };
/** One of the two stories at the top. Both can run at the same time. */
type Play = {
  live: boolean;
  /** The last step that is done, or none at the start. The page opens at the end. */
  step: Step | null;
  /** Sending a run to testnet, or only playing one again. */
  busy: "" | "live" | "replay";
  slow: boolean;
  failed: string;
  /** What Stellar says about the accounts of the recorded run. */
  ends: string;
};
const opening = (): Play => ({ live: false, step: "compare", busy: "", slow: false, failed: "", ends: "" });
const plays: Record<Story, Play> = { large: opening(), night: opening() };
const state = { story: "large" as Story, case: "crash" as Shown };

/** One of the other days: recorded, or the visitor's own. The split has a page where it runs. */
type Day = { receipts: Record<Side, Receipt[]>; say: string; from: string; button: string; busy: boolean };
const bothSides = (list: readonly Receipt[], one: Exclude<Shown, "split">): Day["receipts"] => ({
  plain: named(list, "plain", ANSWERS[one].plain),
  vault: named(list, "vault", ANSWERS[one].vault),
});
const recordedDay = (one: Shown, receipts: Day["receipts"], date = recorded.date, plain = date): Day => ({
  receipts,
  say: CASE[one],
  from: plain === date ? recordedOn(date) : recordedApart(date, plain),
  button: one === "crash" ? "Run the first minute on testnet" : "Run it on testnet",
  busy: false,
});
const { alone, liquidation } = recorded;
const { frames } = splits.runs["count-first"];
const days: Record<Shown, Day> = {
  crash: recordedDay(
    "crash",
    { plain: named(alone.receipts, "plain", ["went-through"]), vault: named(liquidation.receipts, "vault", ANSWERS.crash.vault) },
    liquidation.date,
    alone.date,
  ),
  mismatch: recordedDay("mismatch", bothSides(recorded.cases.mismatch, "mismatch")),
  split: recordedDay(
    "split",
    { plain: splitReceipts(frames, "plain"), vault: splitReceipts(frames, "vault") },
    splits.date,
  ),
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const inside = (side: Loan, what: string) => $(side).querySelector<HTMLElement>(what)!;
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

function view(story: Story): View {
  const { step } = plays[story];
  return story === "large" ? viewDay(step, runs.large) : viewNight(step, runs.night);
}

function write(side: Loan, now: { number: string; unit: string; why: string; drawing: string; paid: boolean; sold: boolean }) {
  for (const field of ["number", "unit", "why"] as const) setText(inside(side, `[data-field=${field}]`), now[field]);
  $(side).classList.toggle("paid", now.paid);
  $(side).classList.toggle("sold", now.sold);
  inside(side, ".scene").setAttribute("aria-label", now.drawing);
}

function render() {
  const { story } = state;
  const { live, step, busy, failed } = plays[story];
  const steps: readonly Step[] = STEPS[story];
  const at = step ? steps.indexOf(step) : -1;
  const { tally, drawing, say, more, paid, sold } = view(story);
  for (const side of SIDES) {
    const why = story === "large" ? whyDay(side, step, live, recorded.whole) : "";
    write(side, { ...tally(side), why, drawing: drawing(side), paid, sold: sold && side === "plain" });
  }
  write("solo", viewSolo(step, live, solo, recorded.whole));
  $("solo").hidden = story === "night";
  $("solo").classList.toggle("apart", live);
  setText($("more"), more);
  $("more").hidden = !more;

  const next = steps[at + 1];
  const doing = next && (story === "large" ? DOING_DAY : DOING)[next];
  setText($("say"), failed || (busy === "live" && doing) || say);
  setText($("origin"), origin());
  const start = story === "large" ? "Run it on testnet" : "Pay the dividend";
  setText($("go-text"), busy === "live" ? "Working…" : failed ? "Try again" : live ? "Run it again" : start);
  $<HTMLButtonElement>("go").disabled = Boolean(busy);
  $<HTMLButtonElement>("again").disabled = Boolean(busy || failed);
  for (const [index, bar] of [...$("steps").children].entries()) {
    setText(bar as HTMLElement, STEP[steps[index]!]);
    bar.classList.toggle("done", index <= at);
    if (index === at) bar.setAttribute("aria-current", "step");
    else bar.removeAttribute("aria-current");
  }
  renderReceipts();
}

/** Where the numbers on screen come from. */
function origin(): string {
  const { live, busy, failed, slow, ends } = plays[state.story];
  if (failed) return failed === UNEXPECTED ? "" : AGAIN;
  if (busy === "live" && slow) return TRYING;
  if (busy === "live") {
    const sent = state.story === "large" ? runs.large.receipts.length : 0;
    const count = sent ? ` ${sent} receipt${sent === 1 ? "" : "s"} so far.` : "";
    return `Live on Stellar testnet.${count} It takes about a minute.`;
  }
  if (ends) return ends;
  if (!live) return `${recordedOn(runs[state.story].date)} Your own run needs no wallet.`;
  return "Your run, on Stellar testnet.";
}

/** The dividend moves once: into the pool's insurance fund, or into the vault. */
function pay() {
  if (still.matches) return;
  const { live } = plays[state.story];
  for (const side of [...SIDES, "solo"] as const) {
    if (side === "solo" && (live || $(side).hidden)) continue;
    const strip = inside(side, ".strip");
    const above = strip.getBoundingClientRect().height + 2;
    const block = inside(side, ".block").getBoundingClientRect().top;
    // On top of the shares, where the dividend belongs. With a vault it stays there.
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

/** Show that a step is done. The story on screen may be the other one. */
function reach(story: Story, step: Step | null) {
  const before = plays[story].step;
  plays[story].step = step;
  if (state.story !== story) return;
  render();
  if (step === "dividend" && before !== step) pay();
}

/** Play the run on screen again. It sends nothing. */
async function replay() {
  const { story } = state;
  const play = plays[story];
  if (play.busy) return;
  play.busy = "replay";
  reach(story, null);
  for (const step of STEPS[story]) {
    await wait(PACE);
    if (step === "compare") play.busy = "";
    reach(story, step);
  }
}

/** Take both loans through the large dividend. It ends while Blend alone is still selling. */
async function runLarge(landed: () => void) {
  for await (const step of (await fund()).fundDay("dividend")) {
    runs.large = goOn(runs.large, step);
    landed();
  }
  for (const side of SIDES) {
    if (runs.large.answers[side].join() !== ANSWERS.dividend[side]!.join()) return UNEXPECTED;
  }
  return "";
}

/** Take both loans through one night. */
async function runNight(landed: () => void) {
  for await (const one of (await fund()).dividend()) {
    runs.night = land(runs.night, one);
    landed();
  }
  return "";
}

/** Run the story on screen on testnet, with new throwaway accounts. */
async function run() {
  const { story } = state;
  const play = plays[story];
  if (play.busy) return;
  const today = new Date().toISOString().slice(0, 10);
  const large = story === "large";
  if (large) runs.large = freshDay(today, recorded.whole);
  else runs.night = fresh(today, recorded.deposited);
  Object.assign(play, { busy: "live", live: true, slow: false, failed: "", ends: "" });
  reach(story, null);
  const patience = watch(() => {
    play.slow = true;
    if (state.story === story) render();
  });
  const landed = () => {
    patience.step();
    play.slow = false;
    reach(story, large ? reachedDay(runs.large) : reached(runs.night));
  };
  try {
    play.failed = await (large ? runLarge : runNight)(landed);
    play.busy = "";
    reach(story, "compare");
  } catch (error) {
    console.warn(error);
    Object.assign(play, { busy: "", failed: FAILED });
    if (state.story === story) render();
  } finally {
    patience.stop();
  }
}

/** Read what the borrowers of the recorded runs have, right now. */
async function checkEnds(story: Story) {
  const say = (ends: string) => {
    plays[story].ends = ends;
    if (state.story === story) setText($("origin"), origin());
  };
  const button = $<HTMLButtonElement>("ends");
  button.disabled = true;
  say("Reading the recorded accounts…");
  try {
    const { finalBalances, soloBalance } = await import("./results.ts");
    const { plain, vault } = finalBalances(story, recorded);
    say(balances(await Promise.all(story === "large" ? [plain, soloBalance(solo), vault] : [plain, vault])));
  } catch (error) {
    console.warn(error);
    say(FAILED);
  }
  button.disabled = false;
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
  if (button.disabled) return;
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
  anchor.append(text, " ", document.querySelector("#night-link svg")!.cloneNode(true));
  return anchor;
}

function renderReceipts() {
  const { story } = state;
  const { live, busy } = plays[story];
  const running = busy === "live";
  setText($("receipts-from"), live ? "From your run on Stellar testnet." : recordedOn(runs[story].date));
  setText($("receipts-note"), NOTE[story]);
  $("receipts-solo").hidden = story === "night";
  const rows = story === "large" ? linesDay(runs.large) : lines(runs.night);
  const drawn = JSON.stringify([running, rows]);
  const body = $("receipts");
  if (body.dataset.drawn === drawn) return;
  body.dataset.drawn = drawn;
  body.replaceChildren(...rows.map((row) => receiptRow(row, running)));
}

function receiptRow({ title, ...found }: Line, running: boolean) {
  const line = document.createElement("tr");
  const head = document.createElement("th");
  head.scope = "row";
  head.textContent = title;
  line.append(head);
  for (const side of SIDES) {
    const cell = line.insertCell();
    const where = side === "plain" ? "Blend alone" : "with SplitProof";
    cell.append(...found[side].map((one) => link(one, `${title}, ${where}`)));
    if (found[side].length) continue;
    cell.className = "waiting";
    cell.textContent = running ? "Waiting" : title === "The way home" ? "Still for sale" : "None";
  }
  return line;
}

/* The other days */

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
async function runCase(one: Exclude<Shown, "split">) {
  const now = days[one];
  if (now.busy) return;
  const show = (change: Partial<Day>) => {
    Object.assign(now, change);
    if (state.case === one) renderCase();
  };
  const live = "Live on Stellar testnet. It takes about a minute.";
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
    const say = expected ? done : UNEXPECTED;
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

/* What SplitProof says about some stocks right now */

async function renderToday() {
  const { STOCKS, fromRegistry, fromSplitProof, shares } = await import("./stocks.ts");
  const shown = TODAY.map((symbol) => STOCKS.findIndex((stock) => stock.symbol === symbol));
  const [counts, values] = await Promise.all([
    fromRegistry(),
    fromSplitProof(shown.map((index) => STOCKS[index]!)),
  ]);
  for (const [row, index] of shown.entries()) {
    const words = tokenWords(shares(counts[index]!.now), values[row]?.dollars ?? null);
    const cells = document.querySelectorAll<HTMLElement>(`[data-stock=${TODAY[row]}] td`);
    for (const [cell, text] of words.entries()) setText(cells[cell]!, text);
  }
  const times = values.flatMap((value) => value?.time ?? []);
  if (times.length) setText($("today-from"), todayFrom(1_000 * Math.max(...times), Date.now()));
}

/** What the open pool lends on one SanDisk token, at the price of now. */
async function renderPool() {
  const { lends, livePool } = await import("./pool.ts");
  const { count, token } = await livePool();
  const show = (name: string, text: string) => setText(document.querySelector<HTMLElement>(`[data-live=${name}]`)!, text);
  const upTo = (value: number | null) => (value === null ? "No price for now" : `$${lends(value).toFixed(2)}`);
  show("count", String(count));
  show("alone", upTo(token && token / count));
  show("limit", upTo(token));
  return token;
}

/** What the three steps say before anybody takes the loan. */
const PLAN = [...$("loan").children].map((step) => step.innerHTML);

/** A whole loan in that pool: borrow, ask for too much, and pay back. */
async function takeLoan() {
  const button = $<HTMLButtonElement>("borrow");
  if (button.disabled) return;
  const steps = [...$("loan").children] as HTMLElement[];
  button.disabled = true;
  setText(button, "Working…");
  for (const [index, step] of steps.entries()) {
    step.className = "";
    step.innerHTML = PLAN[index]!;
  }
  setText($("loan-say"), "Making a test account and buying one SanDisk token. This takes half a minute…");
  const patience = watch(() => setText($("loan-say"), TRYING));
  let at = 0;
  try {
    const [{ borrow }, token] = await Promise.all([import("./borrow.ts"), renderPool()]);
    if (token === null) throw new Error("SplitProof gives no price right now.");
    for await (const { say, hash } of borrow(token, 100)) {
      patience.step();
      const step = steps[at]!;
      const [title, detail] = loanStep(at++, say);
      step.className = "done";
      setText(step.querySelector("b")!, title);
      setText(step.querySelector("span")!, detail);
      if (hash) step.append(link({ hash, name: "Receipt" }, title));
      setText($("loan-say"), "Live on Stellar testnet. Next step…");
    }
    setText($("loan-say"), "Your loan, on Stellar testnet. The pool lent, refused and got its dollars back.");
    setText(button, "Borrow again");
  } catch (error) {
    console.warn(error);
    setText($("loan-say"), `${FAILED} ${AGAIN}`);
    setText(button, "Try again");
  } finally {
    patience.stop();
    button.disabled = false;
  }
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
$("borrow").addEventListener("click", () => void takeLoan());
$("ends").addEventListener("click", () => void checkEnds(state.story));
$("stories").addEventListener("change", (event) => {
  state.story = (event.target as HTMLInputElement).value as Story;
  render();
});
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
$("receipts-solo").append(...solo.receipts.flatMap((one) => [" ", link(one, "with the vault alone")]));
render();
renderCase();
void lastNight().then(renderNight, (error) => console.warn(error));
void fund()
  .then(() => Promise.all([renderToday(), renderPool()]))
  .catch((error) => console.warn(error));
