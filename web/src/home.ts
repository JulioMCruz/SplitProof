import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./workspace.css";
import "./simulator.css";
import type { Contracts, Offer, Receipt, Way } from "./fund.ts";
import fundRecorded from "./fund-recorded.json";
import { cardEarly, earlyAsTold, linesEarly, reachedEarly, sentenceEarly, type EarlyStep } from "./home-early.ts";
import { cardPause, linesPause, pauseAsTold, reachedPause, sentencePause, type PauseStep } from "./home-pause.ts";
import { cardSplit, linesSplit, opensOn, reachedSplit, sentenceSplit, splitAsTold, type SplitStep } from "./home-split.ts";
import {
  ANSWERS,
  MISMATCH,
  NEXT,
  NOTE,
  RESULTS,
  SELLING,
  START,
  STEP,
  STEPS,
  WITHOUT,
  YOURS,
  card,
  cardNight,
  checkWords,
  checked,
  day,
  doing,
  fresh,
  freshDay,
  goOn,
  isAnswer,
  isStock,
  land,
  lines,
  linesDay,
  loanStep,
  POOL_FAILED,
  POOL_NOW,
  mainnetWords,
  more,
  named,
  nightWords,
  over,
  reached,
  reachedDay,
  sentence,
  sentenceDay,
  short,
  type Card,
  type Fall,
  type FallStory,
  type Found,
  type Line,
  type Result,
  type Run,
  type Step,
  type StockStory,
  type Story,
} from "./home-words.ts";
import { lastNight, type Night } from "./night.ts";
import { openPool, showHolds } from "./open-pool.ts";
import splits from "./recorded.json";
import type { Told } from "./results.ts";
import type { Frame } from "./run.ts";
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
const stocks: Record<StockStory, { date: string; frames: Frame[] }> = {
  split: { date: splits.date, frames: splits.runs["count-first"].frames as Frame[] },
  early: { date: splits.date, frames: splits.runs["price-first"].frames as Frame[] },
  pause: { date: splits.date, frames: splits.runs.crash.frames as Frame[] },
};
/** What a stock goes through in each of the three: its name on testnet, and the page's words for it. */
const STOCK = {
  split: { play: "count-first", reached: reachedSplit, told: splitAsTold },
  early: { play: "price-first", reached: reachedEarly, told: earlyAsTold },
  pause: { play: "crash", reached: reachedPause, told: pauseAsTold },
} as const;
/** One of the stories at the top. All of them can run at the same time. */
type Play = {
  live: boolean;
  /** The last step that is done, or none at the start. The page opens at the end, and a split where both answer. */
  step: Step | null;
  /** Sending a run to testnet, waiting for the visitor to sell the loans, or only playing one again. */
  busy: "" | "live" | "yours" | "replay";
  slow: boolean;
  failed: string;
  /** The run of a dividend that waits for both sales. */
  whole: boolean;
  /** Which run this is. The sale of an older one stops when another begins. */
  turn: number;
  sell?: () => void;
  /** What each sale offers right now. */
  offers: Partial<Record<Way, Offer>>;
  /** The contracts and accounts of the run on screen. Those of a stock are in its receipts. */
  where?: Contracts;
  /** With a stock, who runs the live one, and since when. */
  by?: string;
  since: number;
  /** What Stellar has for each final number of a live run, once it was read again. */
  found: Partial<Record<Way, Found | null>>;
  asked: Set<Way>;
};
const opening = (where?: Contracts): Play => ({ live: false, step: "compare", busy: "", slow: false, failed: "", whole: false, turn: 0, offers: {}, since: 0, found: {}, asked: new Set(), ...(where && { where }) });
const plays: Record<Story, Play> = {
  dividend: opening(recorded.whole.dividend.contracts),
  crash: opening(recorded.whole.crash.contracts),
  split: { ...opening(), step: "ask" },
  early: { ...opening(), step: "sell" },
  pause: opening(),
  night: opening(recorded.contracts),
};
const state = { story: "split" as Story };
/** What Stellar has right now for the accounts of the recorded runs. */
const accounts: Partial<Record<Story, Partial<Record<Way, Found | null>>>> = {};

/** The day when the numbers do not match: recorded, or the visitor's own. */
const mismatch = {
  receipts: named(recorded.cases.mismatch, "vault", ANSWERS.mismatch.vault),
  say: MISMATCH,
  from: recordedOn(recorded.date),
  button: "Run it on testnet",
  busy: false,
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

/** One loan as it is now, or nothing: the vault alone is only there on the days with a fall. */
function cardOf(way: Way): Card | null {
  const { story } = state;
  const { live, step, offers } = plays[story];
  if (story === "night" || isStock(story)) {
    if (way === "solo") return null;
    if (story === "night") return cardNight(way, step, night);
    const { frames } = stocks[story];
    if (story === "split") return cardSplit(way, step as SplitStep, frames);
    return story === "early" ? cardEarly(way, step as EarlyStep, frames) : cardPause(way, step as PauseStep, frames);
  }
  const still = live && (step === "compare" || offers[way]) ? { offer: offers[way], recorded: recorded.whole[story] } : undefined;
  return card(way, step, story, falls[story], still);
}

/** `moved` is for a step that just happened, not for a story that was chosen. */
function render(moved = false) {
  const { story } = state;
  const { live, step, busy, failed, whole } = plays[story];
  const steps: readonly Step[] = STEPS[story];
  const at = step ? steps.indexOf(step) : -1;
  for (const way of WAYS) {
    const now = cardOf(way);
    $(way).hidden = !now;
    if (now) renderCard(way, now, moved);
  }
  const extra = story === "dividend" || story === "night" ? more(step, story === "night" ? night : falls.dividend) : "";
  setText($("more"), extra);
  $("more").hidden = !extra;

  const next = steps[at + 1];
  const going = busy === "live" && next && (whole && step === "sell" ? SELLING : doing(story, next));
  setText($("say"), failed || (busy === "yours" && YOURS[story]!.say) || going || told(story, step));
  setText($("origin"), origin());
  // Nobody has to look for the other parts of the test.
  const other = nextStory();
  let text = START[story];
  if (live) text = other?.button ?? "Run it again";
  if (failed) text = "Try again";
  if (busy === "live") text = "Working…";
  const yours = busy === "yours";
  if (yours) text = YOURS[story]!.button;
  setText($("go-text"), text);
  $<HTMLButtonElement>("go").disabled = Boolean(busy) && !yours;
  $("again").hidden = Boolean(busy || failed);
  $("whole").hidden = Boolean(busy) || story !== "dividend";
  $("early").hidden = Boolean(busy) || story !== "split";
  for (const [index, bar] of ([...$("steps").children] as HTMLElement[]).entries()) {
    bar.hidden = index >= steps.length;
    if (index === at) bar.setAttribute("aria-current", "step");
    else bar.removeAttribute("aria-current");
    if (bar.hidden) continue;
    setText(bar, STEP[steps[index]!]);
    bar.classList.toggle("done", index <= at);
  }
  $("demo").dataset.story = story;
  setText(inside("plain", "h2"), WITHOUT[story]);
  inside("plain", ".picture").dataset.name = WITHOUT[story];
  renderReceipts();
}

/** The sentence for a step that is done. */
function told(story: Story, step: Step | null): string {
  if (story === "night") return sentence(step, night);
  if (story === "split") {
    const { live, busy } = plays.split;
    if (step === "ask" && !live && !busy) return opensOn(stocks.split.frames);
    return sentenceSplit(step as SplitStep, stocks.split.frames);
  }
  if (story === "early") return sentenceEarly(step as EarlyStep, stocks.early.frames);
  if (story === "pause") return sentencePause(step as PauseStep, stocks.pause.frames);
  return sentenceDay(story, step, falls[story]);
}

/** What the visitor has not tried yet, once a run of theirs is over. */
function nextStory() {
  const { live, busy, failed } = plays[state.story];
  const next = NEXT[state.story];
  return live && !busy && !failed && next && !plays[next.story].live ? next : undefined;
}

/** With a stock, how much of the loan it covers. */
function renderCover(way: Way, { stock, loan, square, name = "Stock", forSale }: NonNullable<Card["cover"]>) {
  const squares = (amount: number) => Math.round((2 * amount) / square) / 2;
  const [all, covered] = [squares(loan), squares(Math.min(loan, stock))];
  const size = { stock: squares(stock), loan: Math.min(all, 12), rest: Math.max(0, all - 12), covered };
  for (const [name, many] of Object.entries(size)) {
    // Without the gap after the last square.
    inside(way, `[data-cover=${name}]`).setAttribute("width", String(Math.max(0, 10 * many - (many % 1 ? 0 : 2))));
  }
  inside(way, "[data-cover=stock]").setAttribute("fill", `url(#icon-${forSale ? "gone" : "ink"})`);
  setText(inside(way, "[data-worth=name]"), name);
  setText(inside(way, "[data-worth=stock]"), `$${Math.round(stock).toLocaleString("en-US")}`);
  setText(inside(way, "[data-worth=loan]"), `$${Math.round(loan).toLocaleString("en-US")}`);
}

/** The step where both pools of a stock answer the same request, in one transaction. */
const ANSWERED: Record<StockStory, Step> = { split: "ask", early: "sell", pause: "sell" };
const answered = (story: Story) => isStock(story) && plays[story].step === ANSWERED[story];

/** Where to see what is behind a final number: the account, or with a stock the last answer of the pool. */
function proof(way: Way): string | undefined {
  const { story } = state;
  if (isStock(story)) {
    const last = story !== "pause" && way === "vault" && !answered(story) ? "lent" : "struck";
    const hash = stocks[story].frames.find(({ step }) => step === last)?.hash;
    return hash && `${EXPLORER}/testnet/tx/${hash}`;
  }
  const { where } = plays[story];
  const who = (story === "crash" ? where?.lenders : where?.borrowers)?.[way];
  return who && `${EXPLORER}/testnet/account/${who}`;
}

function renderCard(way: Way, now: Card, moved: boolean) {
  const { story } = state;
  const { live, offers } = plays[story];
  for (const field of ["number", "unit", "why"] as const) setText(inside(way, `[data-field=${field}]`), now[field]);
  const box = $(way);
  const pays = now.paid && !box.classList.contains("paid");
  for (const name of ["paid", "half", "sold"] as const) box.classList.toggle(name, now[name]);
  inside(way, ".scene").setAttribute("aria-label", now.drawing);
  if (moved && pays) pay(way);
  if (now.cover) renderCover(way, now.cover);

  // Under the number: how far its sale is, or what the account behind it has on Stellar.
  const offer = now.final ? undefined : offers[way];
  const bar = box.querySelector("progress")!;
  bar.hidden = !offer;
  if (offer) bar.value = Math.min(1, offer.ledger / offer.of);
  const link = inside(way, ".check") as HTMLAnchorElement;
  const where = proof(way);
  link.hidden = !where || !(now.final || answered(story));
  if (link.hidden || !where) return;
  link.href = where;
  if (!now.final) return setText(link, "See the transaction");
  if (live) void readRun(story, way);
  setText(link, checkWords((live ? plays[story].found : accounts[story])?.[way]));
}

/** Where the numbers on screen come from. */
function origin(): string {
  const { story } = state;
  const { live, busy, failed, slow, offers, whole } = plays[story];
  if (failed) return failed === UNEXPECTED ? "" : AGAIN;
  if (busy === "live" && slow) return TRYING;
  const sent = story === "night" ? 0 : isStock(story) ? stocks[story].frames.length : falls[story].receipts.length;
  const receipts = sent ? ` ${sent} receipt${sent === 1 ? "" : "s"} so far.` : "";
  if (busy === "yours") return `Live on Stellar testnet.${receipts} The run waits for you.`;
  if (busy === "live" && whole) return `Live on Stellar testnet.${receipts} It takes about 20 minutes, so keep this page open.`;
  const half = story === "dividend" ? " and a half" : "";
  if (busy === "live") return `Live on Stellar testnet.${receipts} It takes about a minute${half}.`;
  if (live && !whole && Object.keys(offers).length) return "Your run, on Stellar testnet. Keep this page open, and the sale goes on to its end.";
  if (live) return "Your run, on Stellar testnet.";
  return `Recorded ${day(dateOf(story))}. New runs take about a minute${half}. No wallet needed.`;
}

const dateOf = (story: Story) => (story === "night" ? night : isStock(story) ? stocks[story] : falls[story]).date;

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

/** Run the story on screen on testnet, with new throwaway accounts. On a `whole` day of a dividend, it comes when
 * both sales are over, and the three loans go home. */
async function run(whole = false) {
  const { story } = state;
  const play = plays[story];
  if (play.busy) return;
  const turn = play.turn + 1;
  const today = new Date().toISOString().slice(0, 10);
  if (story === "night") night = fresh(today, recorded.deposited);
  else if (isStock(story)) stocks[story] = { date: today, frames: [] };
  else falls[story] = freshDay(today);
  Object.assign(play, { live: true, busy: "live", slow: false, failed: "", whole, turn, offers: {}, since: Date.now(), found: {}, asked: new Set() });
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
    /** The run waits here until the visitor does their part. */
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
    if (isStock(story)) {
      const { frames } = stocks[story];
      const its = STOCK[story];
      for await (const frame of (await import("./play.ts")).playing(its.play, press, (address) => (play.by = address))) {
        frames.push(frame);
        landed(its.reached(frames));
      }
      if (!its.told(frames)) play.failed = UNEXPECTED;
      return finish();
    }
    const offered = (way: Way, offer: Offer) => {
      if (play.turn !== turn) throw new Error("Another run began.");
      play.offers[way] = offer;
      // A sale that goes on is not a slow network.
      if (play.busy) patience.step();
      show();
    };
    for await (const step of (await fund()).fundDay(story, { beside: ["plain", "solo"], opened, press, offered, inOrder: whole })) {
      if (play.turn !== turn) return;
      falls[story] = goOn(falls[story], step);
      if (step.name === "Sold") delete play.offers[step.receipt.side ?? "vault"];
      // Blend's sale goes on for a quarter of an hour after the rest is over.
      if (!play.busy) {
        show();
        continue;
      }
      landed(reachedDay(falls[story]));
      if (!over(story, falls[story], whole)) continue;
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
  // The night and the fund that crashes show up once somebody asks for them.
  option.closest("label")!.hidden = false;
  render();
  void readAccounts(story);
}

/** Once a live run gives a final number, ask Stellar for the account behind it, and compare. */
async function readRun(story: Story, way: Way) {
  const play = plays[story];
  if (play.asked.has(way)) return;
  play.asked.add(way);
  const { turn } = play;
  let answer: Found | null = null;
  try {
    const { balancesOf } = await import("./results.ts");
    // A server of testnet can be some seconds behind.
    for (let tries = 0; tries < 4 && !answer?.right; tries++) {
      if (tries) await wait(3_000);
      answer = (await balancesOf(toldOf(story))[way]) ?? null;
    }
  } catch (error) {
    console.warn(error);
  }
  if (play.turn !== turn) return;
  play.found[way] = answer;
  if (state.story === story) render();
}

/** The live run of a story, as the page tells it. */
function toldOf(story: Story): Told {
  const { where, by, since } = plays[story];
  if (isStock(story)) return { story, left: { by: by!, since, frames: stocks[story].frames } };
  if (story === "night") return { story, returned: night.returned, contracts: where! };
  return { story, ways: falls[story].ways, contracts: where! };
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
  else setText(note, `${isAnswer(one) ? "In its receipt" : "On Stellar now"}: ${found.found}\u00a0${found.right ? "✓" : "✗"}`);
  note.className = found && found !== "reading" ? (found.right ? "right" : "wrong") : "";
}

/** Both buttons do the same: the one beside the balances, and the one over the table. */
const checking = [...document.querySelectorAll<HTMLButtonElement>("[data-check]")];

async function checkResults() {
  const names = Object.keys(RESULTS) as Result[];
  if (checking.at(0)?.disabled) return;
  const say = (text: string) => document.querySelectorAll<HTMLElement>("[data-check-say]").forEach((line) => setText(line, text));
  for (const button of checking) button.disabled = true;
  say("Reading the receipts, the pools and the accounts from Stellar testnet…");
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
    say(checked(found));
  } catch (error) {
    console.warn(error);
    for (const one of names) renderResult(one, null);
    say(FAILED);
  }
  for (const button of checking) button.disabled = false;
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
  setText($("receipts-from"), live ? "From your run on Stellar testnet." : recordedOn(dateOf(story)));
  setText($("receipts-note"), NOTE[story]);
  $("receipts-solo").hidden = story === "night" || isStock(story);
  setText($("receipts-plain"), WITHOUT[story]);
  const rows = linesOf(story);
  const waiting = running ? "Waiting" : Object.keys(offers).length ? "Still for sale" : "None";
  const drawn = JSON.stringify([waiting, rows]);
  const body = $("receipts");
  if (body.dataset.drawn === drawn) return;
  body.dataset.drawn = drawn;
  body.replaceChildren(...rows.map((row) => receiptRow(row, waiting)));
}

function linesOf(story: Story): Line[] {
  if (story === "night") return lines(night);
  if (story === "split") return linesSplit(stocks.split.frames);
  if (story === "early") return linesEarly(stocks.early.frames);
  return story === "pause" ? linesPause(stocks.pause.frames) : linesDay(falls[story]);
}

const nameOf = (way: Way) => ({ plain: WITHOUT[state.story], solo: "The vault alone", vault: "With SplitProof" })[way];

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
    cell.dataset.side = nameOf(way);
    cell.append(...receipts.map((one) => link(one, `${title}, ${nameOf(way)}`)));
    if (receipts.length) continue;
    cell.className = "waiting";
    cell.textContent = title === "A liquidator buys" && way === "vault" ? "Nothing was sold" : waiting;
  }
  return line;
}

/* The day when the numbers do not match */

function renderMismatch() {
  const { receipts, say, from, button, busy } = mismatch;
  setText($("case-say"), say);
  setText($("case-from"), from);
  setText($("case-go"), button);
  $<HTMLButtonElement>("case-go").disabled = busy;
  const items = receipts.map((one) => {
    const item = document.createElement("li");
    item.append(link(one, "the numbers do not match"));
    return item;
  });
  $("case-vault").replaceChildren(...items);
}

/** Play that day on testnet. */
async function runMismatch() {
  if (mismatch.busy) return;
  const show = (change: Partial<typeof mismatch>) => {
    Object.assign(mismatch, change);
    renderMismatch();
  };
  const live = "Live on Stellar testnet. It takes about a minute.";
  show({ receipts: [], say: "Opening a new pool and its loan…", from: live, button: "Working…", busy: true });
  const patience = watch(() => show({ from: TRYING }));
  const answers: Answer[] = [];
  const found: Receipt[] = [];
  try {
    for await (const { say, receipt, answer } of (await fund()).fundDay("mismatch")) {
      patience.step();
      found.push(receipt);
      if (answer) answers.push(answer);
      show({ receipts: named(found, "vault", answers), say: `${say}.`, from: live });
    }
    const say = answers.join() === ANSWERS.mismatch.vault!.join() ? MISMATCH : UNEXPECTED;
    show({ say, from: "Your run, on Stellar testnet.", button: "Run it again", busy: false });
  } catch (error) {
    console.warn(error);
    show({ say: FAILED, from: AGAIN, button: "Try again", busy: false });
  } finally {
    patience.stop();
  }
}

/* The real tokens, on Stellar's main network */

/** Ask the main network who may hold the real tokens. It only reads. */
async function askMainnet() {
  const button = $<HTMLButtonElement>("mainnet-go");
  if (button.disabled) return;
  button.disabled = true;
  setText($("mainnet-say"), "Reading Stellar's main network…");
  try {
    const [{ mainnet }, { STOCKS }] = await Promise.all([import("./mainnet.ts"), import("./stocks.ts")]);
    const found = await mainnet();
    const { say, ...words } = mainnetWords(found, STOCKS.length);
    showHolds(found.closed);
    for (const [name, text] of Object.entries(words)) setText(document.querySelector<HTMLElement>(`[data-main=${name}]`)!, text);
    setText($("mainnet-say"), say);
    setText(button, "Read it again");
  } catch (error) {
    console.warn(error);
    setText($("mainnet-say"), "Stellar's main network did not answer. Try again in a minute.");
  }
  button.disabled = false;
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
  setText($("pool-from"), POOL_NOW);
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

function renderNight(night: Omit<Night, "rate" | "to">) {
  const { when, amount, who } = nightWords(night, Date.now());
  setText($("night-when"), when);
  setText($("night-amount"), amount);
  setText($("night-who"), who);
  // A share of BENJI is worth $1.00.
  setText(document.querySelector<HTMLElement>("[data-night=amount]")!, `$${amount.split(" ")[0]}`);
  const nights = when.startsWith("Last") ? "last night" : who.replace(/^.* on /, "on ");
  setText(document.querySelector<HTMLElement>("[data-night=when]")!, `${nights}, ${who.replace(/ on .*$/, "")}`);
  $<HTMLAnchorElement>("night-link").href = `${EXPLORER}/public/tx/${night.hash}`;
}

$("go").addEventListener("click", () => {
  const { sell } = plays[state.story];
  if (sell) return sell();
  const next = nextStory();
  if (next) choose(next.story);
  void run();
});
$("again").addEventListener("click", () => void replay());
$("whole").addEventListener("click", () => void run(true));
$("case-go").addEventListener("click", () => void runMismatch());
for (const button of checking) button.addEventListener("click", () => void checkResults());
$("mainnet-go").addEventListener("click", () => void askMainnet());
$("borrow").addEventListener("click", () => void takeLoan());
$("copy").addEventListener("click", async () => {
  const done = await navigator.clipboard.writeText($("command").textContent ?? "").then(
    () => true,
    () => false,
  );
  setText($("copy"), done ? "Copied" : "Select it to copy");
  setTimeout(() => setText($("copy"), "Copy"), 2_000);
});
$("stories").addEventListener("change", (event) => choose((event.target as HTMLInputElement).value as Story));
for (const go of document.querySelectorAll<HTMLElement>("[data-show]")) {
  go.addEventListener("click", () => {
    choose(go.dataset.show as Story);
    $("demo").scrollIntoView({ behavior: still.matches ? "auto" : "smooth" });
  });
}
// The night we recorded, until Stellar answers with the last one.
renderNight({
  paid: Date.parse("2026-12-27T23:48:16Z"),
  date: "2026-12-27",
  amount: 121_124.25,
  payments: 1_021,
  hash: "2a5a62c32c8a2b3688d663199809274325fd7dcc2aa13df69c2c053efd5440d9",
});
render();
renderMismatch();
void lastNight().then(renderNight, (error) => console.warn(error));
void fund()
  .then(() =>
    Promise.all([
      readAccounts("split"),
      openPool(),
      // The two limits stay as the page opened with them, and it says from when they are.
      renderPool().catch((error) => {
        console.warn(error);
        setText($("pool-from"), POOL_FAILED);
      }),
    ]),
  )
  .catch((error) => console.warn(error));
