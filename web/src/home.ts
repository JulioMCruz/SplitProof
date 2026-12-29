import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import type { Contracts, Offer, Receipt, Side, Way } from "./fund.ts";
import fundRecorded from "./fund-recorded.json";
import {
  ANSWERS,
  CASE,
  DOING,
  DOING_DAY,
  NOTE,
  NO_RECEIPT,
  RESULTS,
  STEP,
  STEPS,
  YOURS,
  card,
  cardNight,
  checkWords,
  checked,
  day,
  fresh,
  freshDay,
  goOn,
  land,
  lines,
  linesDay,
  loanStep,
  more,
  named,
  nightWords,
  over,
  reached,
  reachedDay,
  sentence,
  sentenceDay,
  short,
  splitReceipts,
  type Card,
  type Fall,
  type FallStory,
  type Found,
  type Line,
  type Result,
  type Run,
  type Shown,
  type Step,
  type Story,
} from "./home-words.ts";
import { lastNight, type Night } from "./night.ts";
import { openPool } from "./open-pool.ts";
import splits from "./recorded.json";
import type { Answer } from "./stage.ts";

const EXPLORER = "https://stellar.expert/explorer";
/** Pace of a run that is played again, in milliseconds per step. */
const PACE = 1_300;
/** How long the dividend takes to move, in milliseconds. */
const MOVE = 1_000;
/** After this long without a step, the page says that it is still trying. In milliseconds. */
const SLOW = 25_000;
/** What the file says, with the names of the ways. */
const recorded = fundRecorded as unknown as Run &
  Omit<typeof fundRecorded, "whole"> & { contracts: Contracts; whole: Record<FallStory, Fall & { contracts: Contracts }> };
const recordedOn = (date: string) => `Recorded on Stellar testnet on ${day(date)}.`;
const SIDES: readonly Side[] = ["plain", "vault"];
const WAYS: readonly Way[] = ["plain", "solo", "vault"];
/** The code that talks to testnet is large, so it comes after the page is on screen. */
const fund = () => import("./fund.ts");

const FAILED = "Stellar testnet is slow or out of reach.";
const AGAIN = "Nothing is lost. A new run starts with new test accounts.";
const TRYING = "Testnet is slow right now. Still trying…";
const UNEXPECTED = "A pool gave an unexpected answer. The receipts show each step.";

/** The recorded runs, until the visitor starts one. */
const falls: Record<FallStory, Fall> = { ...recorded.whole };
let night: Run = recorded;
/** One of the stories at the top. All of them can run at the same time. */
type Play = {
  live: boolean;
  /** The last step that is done, or none at the start. The page opens at the end. */
  step: Step | null;
  /** Sending a run to testnet, waiting for the visitor to sell the loans, or only playing one again. */
  busy: "" | "live" | "yours" | "replay";
  slow: boolean;
  failed: string;
  /** Which run this is. The sale of an older one stops when another begins. */
  turn: number;
  sell?: () => void;
  /** What each sale offers right now. */
  offers: Partial<Record<Way, Offer>>;
  /** The contracts and accounts of the run on screen. */
  where: Contracts;
};
const opening = (where: Contracts): Play => ({ live: false, step: "compare", busy: "", slow: false, failed: "", turn: 0, offers: {}, where });
const plays: Record<Story, Play> = {
  dividend: opening(recorded.whole.dividend.contracts),
  crash: opening(recorded.whole.crash.contracts),
  night: opening(recorded.contracts),
};
const state = { story: "dividend" as Story, case: "mismatch" as Shown };
/** What Stellar has right now for the accounts of the recorded runs. */
const accounts: Partial<Record<Story, Partial<Record<Way, Found | null>>>> = {};

/** One of the other days: recorded, or the visitor's own. The split has a page where it runs. */
type Day = { receipts: Record<Side, Receipt[]>; say: string; from: string; button: string; busy: boolean };
const recordedDay = (one: Shown, receipts: Day["receipts"], date: string): Day => ({
  receipts,
  say: CASE[one],
  from: recordedOn(date),
  button: "Run it on testnet",
  busy: false,
});
const { frames } = splits.runs["count-first"];
const days: Record<Shown, Day> = {
  mismatch: recordedDay("mismatch", { plain: [], vault: named(recorded.cases.mismatch, "vault", ANSWERS.mismatch.vault) }, recorded.date),
  split: recordedDay("split", { plain: splitReceipts(frames, "plain"), vault: splitReceipts(frames, "vault") }, splits.date),
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const inside = (way: Way, what: string) => $(way).querySelector<HTMLElement>(what)!;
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

/* The loans */

/** One loan as it is now, or nothing: the night has no loan with the vault alone. */
function cardOf(way: Way): Card | null {
  const { story } = state;
  const { live, step, offers } = plays[story];
  if (story === "night") return way === "solo" ? null : cardNight(way, step, night);
  const still = live && step === "compare" ? { offer: offers[way], recorded: recorded.whole[story] } : undefined;
  return card(way, step, story, falls[story], still);
}

/** `moved` is for a step that just happened, not for a story that was chosen. */
function render(moved = false) {
  const { story } = state;
  const { live, step, busy, failed } = plays[story];
  const steps: readonly Step[] = STEPS[story];
  const at = step ? steps.indexOf(step) : -1;
  for (const way of WAYS) {
    const now = cardOf(way);
    $(way).hidden = !now;
    if (now) renderCard(way, now, moved);
  }
  const extra = story === "crash" ? "" : more(step, story === "night" ? night : falls.dividend);
  setText($("more"), extra);
  $("more").hidden = !extra;

  const next = steps[at + 1];
  const doing = next && (story === "night" ? DOING : DOING_DAY)[next];
  const done = story === "night" ? sentence(step, night) : sentenceDay(story, step, falls[story]);
  setText($("say"), failed || (busy === "yours" && YOURS) || (busy === "live" && doing) || done);
  setText($("origin"), origin());
  const yours = busy === "yours";
  // Nobody has to look for the other half of the test.
  const crashNext = story === "dividend" && live && !busy && !failed && !plays.crash.live;
  const start = story === "night" ? "Pay the dividend" : "Run it on testnet";
  const text = yours
    ? "Sell all three loans"
    : busy === "live"
      ? "Working…"
      : failed
        ? "Try again"
        : crashNext
          ? "Now try a real crash"
          : live
            ? "Run it again"
            : start;
  setText($("go-text"), text);
  $("go").classList.toggle("yours", yours || crashNext);
  $<HTMLButtonElement>("go").disabled = Boolean(busy) && !yours;
  $("again").hidden = Boolean(busy || failed);
  for (const [index, bar] of ([...$("steps").children] as HTMLElement[]).entries()) {
    bar.hidden = index >= steps.length;
    if (bar.hidden) continue;
    setText(bar, STEP[steps[index]!]);
    bar.classList.toggle("done", index <= at);
    if (index === at) bar.setAttribute("aria-current", "step");
    else bar.removeAttribute("aria-current");
  }
  $("demo").dataset.story = story;
  renderReceipts();
}

function renderCard(way: Way, now: Card, moved: boolean) {
  const { story } = state;
  const { live, step, offers, where } = plays[story];
  for (const field of ["number", "unit", "why"] as const) setText(inside(way, `[data-field=${field}]`), now[field]);
  const box = $(way);
  const pays = now.paid && !box.classList.contains("paid");
  for (const name of ["paid", "half", "sold"] as const) box.classList.toggle(name, now[name]);
  inside(way, ".scene").setAttribute("aria-label", now.drawing);
  if (moved && pays) pay(way);

  // Under the number: how far its sale is, or what the account behind it has on Stellar.
  const offer = step === "compare" && !now.final ? offers[way] : undefined;
  const bar = box.querySelector("progress")!;
  bar.hidden = !offer;
  if (offer) bar.value = Math.min(1, offer.ledger / offer.of);
  const link = inside(way, ".check") as HTMLAnchorElement;
  const who = (story === "crash" ? where.lenders : where.borrowers)?.[way];
  link.hidden = !now.final || !who;
  if (link.hidden) return;
  link.href = `${EXPLORER}/testnet/account/${who}`;
  // The numbers of a live run were read from those accounts just now.
  const found = live ? { right: true, found: now.number } : accounts[story]?.[way];
  setText(link, checkWords(found));
}

/** Where the numbers on screen come from. */
function origin(): string {
  const { story } = state;
  const { live, busy, failed, slow, offers } = plays[story];
  if (failed) return failed === UNEXPECTED ? "" : AGAIN;
  if (busy === "live" && slow) return TRYING;
  const sent = story === "night" ? 0 : falls[story].receipts.length;
  const receipts = sent ? ` ${sent} receipt${sent === 1 ? "" : "s"} so far.` : "";
  if (busy === "yours") return `Live on Stellar testnet.${receipts} The run waits for you.`;
  if (busy === "live") return `Live on Stellar testnet.${receipts} It takes about a minute${story === "dividend" ? " and a half" : ""}.`;
  if (live && Object.keys(offers).length) return "Your run, on Stellar testnet. Keep this page open, and the sale goes on to its end.";
  if (live) return "Your run, on Stellar testnet.";
  const from = story === "night" ? night.date : falls[story].date;
  return `Recorded on ${day(from)}. Your run needs no wallet.`;
}

/** The dividend moves once: into the pool's insurance fund, or into the vault. */
function pay(way: Way) {
  if (still.matches) return;
  const strip = inside(way, ".strip");
  const above = strip.getBoundingClientRect().height + 2;
  const block = inside(way, ".block").getBoundingClientRect().top;
  // On top of the shares, where the dividend belongs. With a vault it stays there.
  const top = way === "plain" ? block - above - strip.getBoundingClientRect().top : 0;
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

/** Show that a step is done. The story on screen may be another one. */
function reach(story: Story, step: Step | null) {
  plays[story].step = step;
  if (state.story === story) render(true);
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

/** Run the story on screen on testnet, with new throwaway accounts. */
async function run() {
  const { story } = state;
  const play = plays[story];
  if (play.busy) return;
  const turn = play.turn + 1;
  const today = new Date().toISOString().slice(0, 10);
  if (story === "night") night = fresh(today, recorded.deposited);
  else falls[story] = freshDay(today);
  Object.assign(play, { live: true, busy: "live", slow: false, failed: "", turn, offers: {} });
  reach(story, null);
  const show = () => state.story === story && render(true);
  const patience = watch(() => {
    play.slow = true;
    show();
  });
  const landed = (step: Step | null) => {
    patience.step();
    play.slow = false;
    reach(story, step);
  };
  const opened = (where: Contracts) => (play.where = where);
  const finish = () => {
    patience.stop();
    play.busy = "";
    reach(story, "compare");
  };
  try {
    if (story === "night") {
      for await (const one of (await fund()).dividend(opened)) {
        night = land(night, one);
        landed(reached(night));
      }
      return finish();
    }
    /** The run waits here until the visitor sells the loans. */
    const press = () =>
      new Promise<void>((done) => {
        patience.stop();
        play.busy = "yours";
        play.sell = () => {
          play.sell = undefined;
          play.busy = "live";
          patience.step();
          show();
          done();
        };
        show();
      });
    const offered = (way: Way, offer: Offer) => {
      if (play.turn !== turn) throw new Error("Another run began.");
      play.offers[way] = offer;
      show();
    };
    for await (const step of (await fund()).fundDay(story, { beside: ["plain", "solo"], opened, press, offered })) {
      if (play.turn !== turn) return;
      falls[story] = goOn(falls[story], step);
      if (step.name === "Sold") delete play.offers[step.receipt.side ?? "vault"];
      // Blend's sale goes on for a quarter of an hour after the rest is over.
      if (!play.busy) {
        show();
        continue;
      }
      landed(reachedDay(falls[story]));
      if (!over(story, falls[story])) continue;
      const said = ({ answers }: { answers: readonly Answer[] }) => answers.join();
      if (WAYS.some((way) => said(falls[story].ways[way]) !== ANSWERS[story][way]!.join())) play.failed = UNEXPECTED;
      finish();
    }
  } catch (error) {
    if (play.turn !== turn) return;
    console.warn(error);
    // After the visitor's part is over, only a sale can fail. The page says how the recorded one ended.
    if (play.busy) Object.assign(play, { busy: "", failed: FAILED });
    else play.offers = {};
    show();
  } finally {
    patience.stop();
  }
}

/** Show another story, and read what its accounts have right now. */
function choose(story: Story) {
  state.story = story;
  const option = document.querySelector<HTMLInputElement>(`[name=story][value=${story}]`)!;
  option.checked = true;
  // The night is not an answer to the question at the top. It shows up once somebody asks for it.
  option.closest("label")!.hidden = false;
  render();
  void readAccounts(story);
}

async function readAccounts(story: Story) {
  if (accounts[story]) return;
  const found: Partial<Record<Way, Found | null>> = (accounts[story] = {});
  const show = (way: Way, answer: Found | null) => {
    found[way] = answer;
    if (state.story === story) render();
  };
  try {
    const { finalBalances } = await import("./results.ts");
    for (const [way, answer] of Object.entries(finalBalances(story, recorded)) as [Way, Promise<Found>][]) {
      void answer.catch(() => null).then((one) => show(way, one));
    }
  } catch (error) {
    console.warn(error);
    for (const way of WAYS) show(way, null);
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
  const { live, busy, offers } = plays[story];
  const running = busy === "live" || busy === "yours";
  const from = story === "night" ? night.date : falls[story].date;
  setText($("receipts-from"), live ? "From your run on Stellar testnet." : recordedOn(from));
  setText($("receipts-note"), NOTE[story]);
  $("receipts-solo").hidden = story === "night";
  const rows: Line[] = story === "night" ? lines(night) : linesDay(falls[story]);
  const waiting = running ? "Waiting" : Object.keys(offers).length ? "Still for sale" : "None";
  const drawn = JSON.stringify([waiting, rows]);
  const body = $("receipts");
  if (body.dataset.drawn === drawn) return;
  body.dataset.drawn = drawn;
  body.replaceChildren(...rows.map((row) => receiptRow(row, waiting)));
}

const WHERE: Record<Way, string> = { plain: "Blend alone", solo: "The vault alone", vault: "With SplitProof" };

function receiptRow({ title, ...found }: Line, waiting: string) {
  const line = document.createElement("tr");
  const head = document.createElement("th");
  head.scope = "row";
  head.textContent = title;
  line.append(head);
  for (const way of WAYS) {
    const receipts = found[way];
    if (!receipts) continue;
    const cell = line.insertCell();
    cell.dataset.side = WHERE[way];
    cell.append(...receipts.map((one) => link(one, `${title}, ${WHERE[way]}`)));
    if (receipts.length) continue;
    cell.className = "waiting";
    cell.textContent = title === "A liquidator buys" && way === "vault" ? "Nothing was sold" : waiting;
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

/** Play the day when the numbers do not match on testnet. */
async function runCase() {
  const one = "mismatch";
  const now = days[one];
  if (now.busy) return;
  const show = (change: Partial<Day>) => {
    Object.assign(now, change);
    if (state.case === one) renderCase();
  };
  const live = "Live on Stellar testnet. It takes about a minute.";
  show({ receipts: { plain: [], vault: [] }, say: "Opening a new pool and its loan…", from: live, button: "Working…", busy: true });
  const patience = watch(() => show({ from: TRYING }));
  const answers: Answer[] = [];
  const found: Receipt[] = [];
  try {
    for await (const { say, receipt, answer } of (await fund()).fundDay(one)) {
      patience.step();
      found.push(receipt);
      if (answer) answers.push(answer);
      show({ receipts: { plain: [], vault: named(found, "vault", answers) }, say: `${say}.`, from: live });
    }
    const say = answers.join() === ANSWERS[one].vault!.join() ? CASE[one] : UNEXPECTED;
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

/* The pool that is open on testnet */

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
      step.append(link({ hash, name: "Receipt" }, title));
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

$("go").addEventListener("click", () => {
  const { sell, live, busy, failed } = plays[state.story];
  if (sell) return sell();
  if (state.story === "dividend" && live && !busy && !failed && !plays.crash.live) choose("crash");
  void run();
});
$("again").addEventListener("click", () => void replay());
$("case-go").addEventListener("click", () => void runCase());
$("check-go").addEventListener("click", () => void checkResults());
$("borrow").addEventListener("click", () => void takeLoan());
$("stories").addEventListener("change", (event) => choose((event.target as HTMLInputElement).value as Story));
for (const go of document.querySelectorAll<HTMLElement>("[data-show]")) {
  go.addEventListener("click", () => {
    choose(go.dataset.show as Story);
    $("demo").scrollIntoView({ behavior: still.matches ? "auto" : "smooth" });
  });
}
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
void fund()
  .then(() => Promise.all([readAccounts("dividend"), openPool(), renderPool()]))
  .catch((error) => console.warn(error));
