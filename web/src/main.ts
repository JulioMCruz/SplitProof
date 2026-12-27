import type { Keypair } from "@stellar/stellar-sdk";
import "@fontsource-variable/bodoni-moda/opsz.css";
import "@fontsource-variable/bodoni-moda/opsz-italic.css";
import "@fontsource-variable/hanken-grotesk/index.css";
import "./style.css";
import { drawSheet } from "./sheet.ts";
import {
  EXPLORER,
  StageError,
  announce,
  look,
  newVisitor,
  open,
  publish,
  reopen,
  strike,
  type Loan,
  type Outcome,
  type SplitKind,
  type View,
} from "./stage.ts";

/** Seconds between the announcement and the split. The guarded pool goes on hold 10 before. */
const NOTICE = 25;
const HOLD = 10;
/** Blend's settings in both pools: stock counts at 70%, dollars at 95%. */
const CREDIT = 0.7 * 0.95;

/** What the 10 tokens are worth all along. */
const WORTH = 4_000;

type Phase =
  | "idle"
  | "opened"
  | "announced"
  | "effective"
  | "published"
  | "struck"
  | "reopened"
  | "done";

const state = {
  phase: "idle" as Phase,
  kind: "split" as SplitKind,
  busy: "",
  error: "",
  visitor: null as Keypair | null,
  view: null as View | null,
  seenAt: 0,
  first: null as Outcome | null,
  second: null as Outcome | null,
  receipts: [] as { text: string; hash: string }[],
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const usd = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`;
const isSplit = () => state.kind === "split";

const NAME: Record<SplitKind, string> = {
  split: "4-for-1 split",
  reverse: "1-for-10 reverse split",
};

/** What each phase says, what its button does, and what the page says while that runs. */
const STEPS: Record<
  Phase,
  { say: () => string; button?: () => string; doing?: string; run?: () => Promise<void> }
> = {
  idle: {
    say: () => "Two pools, the same loan in each. Only the price source is different.",
    button: () => "Open both loans",
    doing: "Creating a test account and two Blend pools",
    run: async () => {
      const visitor = await newVisitor();
      const sent = await open(visitor);
      state.visitor = visitor;
      record("Two pools funded, the same loan opened in each", sent.hash);
      await next("opened");
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
  },
  opened: {
    say: () => "Each pool holds 10 tokens worth $4,000 and has lent $2,000 against them.",
    button: () => `Announce a ${NAME[state.kind]}`,
    doing: "Announcing it on Stellar",
    run: async () => {
      record(`${NAME[state.kind]} announced`, (await announce(visitor(), state.kind, NOTICE)).hash);
      await next("announced");
      void countDown();
    },
  },
  announced: {
    say: () => {
      const left = secondsLeft();
      const wait = left > 0 ? `It takes effect in ${left} s.` : "Taking effect now.";
      return state.view?.status === "closing"
        ? `${wait} The guarded pool is already on hold.`
        : `${wait} The guarded pool goes on hold ${HOLD} s before.`;
    },
  },
  effective: {
    say: () =>
      `It took effect by itself, with no transaction. One token now stands for ${shares()}.`,
    button: () => "Open the market",
    doing: "Publishing the new price of a share",
    run: async () => {
      record("Feed publishes the new price of one share", (await publish(visitor())).hash);
      await next("published");
    },
  },
  published: {
    say: () =>
      `The feed says ${usd(price())} a share. The plain pool takes that for the price of a token.`,
    button: () =>
      isSplit() ? "Try to liquidate both loans" : "Try to borrow $20,000 more from both",
    doing: "Trying both pools in one transaction",
    run: async () => {
      const sent = await strike(visitor());
      state.first = sent.value;
      record(isSplit() ? "Liquidation tried on both" : "$20,000 more asked from both", sent.hash);
      await next("struck");
    },
  },
  struck: {
    say: () =>
      isSplit()
        ? "The plain pool put a healthy loan up for liquidation. The guarded pool had no price, so it refused."
        : "The plain pool lent $20,000 more against the same $4,000 of stock. The guarded pool had no price, so it refused.",
    button: () => "Check the sum and reopen",
    doing: "SplitProof is checking the numbers",
    run: async () => {
      if (!state.view) return;
      const sent = await reopen(visitor(), state.view.scene);
      record("SplitProof checks the sum and reopens", sent.hash);
      await next("reopened");
    },
  },
  reopened: {
    say: () =>
      `${usd(price())} a share times ${shares()} is still $400 a token. The guarded pool works again.`,
    button: () => "Try the guarded pool again",
    doing: "Trying once more",
    run: async () => {
      const sent = await strike(visitor());
      state.second = sent.value;
      record("Second try", sent.hash);
      await next("done");
    },
  },
  done: {
    say: () => {
      if (state.second?.guarded === "healthy-loan") {
        return "Refused by Blend's own rules this time: the loan is healthy. It was healthy all along.";
      }
      if (state.second?.guarded === "not-enough-collateral") {
        return "Refused by Blend's own rules this time: $4,000 of stock does not cover $22,000.";
      }
      return "The guarded pool gave an unexpected answer. The transactions below show the details.";
    },
    button: () => `Run the ${NAME[isSplit() ? "reverse" : "split"]}`,
    run: async () => restart(isSplit() ? "reverse" : "split"),
  },
};

function visitor(): Keypair {
  if (!state.visitor) throw new Error("Open the loans first.");
  return state.visitor;
}

const price = () => state.view?.sharePrice ?? 400;

function shares(): string {
  const count = state.view?.sharesPerToken ?? 1;
  if (count === 0.1) return "a tenth of a share";
  return count === 1 ? "1 share" : `${count} shares`;
}

function secondsLeft(): number {
  if (!state.view?.effectiveAt) return 0;
  const ledgerNow = state.view.now + (Date.now() - state.seenAt) / 1000;
  return Math.max(0, Math.ceil(state.view.effectiveAt - ledgerNow));
}

function record(text: string, hash: string) {
  state.receipts.push({ text, hash });
}

async function refresh() {
  state.view = await look(visitor());
  state.seenAt = Date.now();
}

/** The step's transaction already went through, so a slow read must not make it run twice. */
async function next(phase: Phase) {
  for (let attempt = 1; ; attempt++) {
    try {
      await refresh();
      break;
    } catch (error) {
      if (attempt === 5) throw error;
      await new Promise((done) => setTimeout(done, 1_500));
    }
  }
  state.phase = phase;
}

/** Follow the ledger's clock until the split is in effect. */
async function countDown() {
  const clock = setInterval(render, 500);
  try {
    while (state.phase === "announced") {
      await new Promise((done) => setTimeout(done, 2_000));
      await refresh().catch(() => undefined);
      if (state.view?.effectiveAt && state.view.now >= state.view.effectiveAt) {
        state.phase = "effective";
      }
    }
  } finally {
    clearInterval(clock);
    render();
  }
}

function restart(kind: SplitKind) {
  Object.assign(state, {
    phase: "idle",
    kind,
    visitor: null,
    view: null,
    first: null,
    second: null,
    receipts: [],
    error: "",
  });
}

async function go() {
  const step = STEPS[state.phase];
  if (state.busy || !step.run) return;
  state.error = "";
  state.busy = step.doing ?? "";
  render();
  try {
    await step.run();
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
  const { phase, kind, busy, error } = state;
  const demo = $("demo");
  demo.dataset.phase = phase;
  demo.dataset.kind = kind;
  demo.dataset.cut = String((state.view?.sharesPerToken ?? 1) !== 1);

  const step = STEPS[phase];
  setText($("say"), busy ? `${busy}…` : error || step.say());
  $("say").classList.toggle("error", Boolean(error) && !busy);
  const button = $<HTMLButtonElement>("go");
  button.hidden = !step.button;
  button.disabled = Boolean(busy);
  setText(button, error ? "Try again" : (step.button?.() ?? ""));
  button.classList.toggle("busy", Boolean(busy));
  $("over").hidden = !error || Boolean(busy) || phase === "idle";

  $("kinds").hidden = phase !== "idle";
  for (const input of document.querySelectorAll<HTMLInputElement>("#kinds input")) {
    input.checked = input.value === kind;
    input.disabled = Boolean(busy);
  }

  const waiting = phase === "effective";
  const held = state.view?.sharesPerToken === 0.1 ? "1/10 share" : shares();
  setText($("sum"), waiting ? `${held}, market closed` : `${held} at ${usd(price())}`);
  const title = document.querySelector<HTMLElement>("#sheet [data-field=shares]");
  if (title) setText(title, held);

  renderPool("plain", state.view?.plain);
  renderPool("guarded", state.view?.guarded);

  $("receipts").hidden = state.receipts.length === 0;
  const list = $("list");
  if (list.childElementCount !== state.receipts.length) {
    list.replaceChildren(...state.receipts.map(receipt));
  }
}

function receipt({ text, hash }: { text: string; hash: string }): HTMLLIElement {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.href = `${EXPLORER}/tx/${hash}`;
  link.target = "_blank";
  link.rel = "noreferrer";
  link.textContent = `${hash.slice(0, 8)}…${hash.slice(-6)}`;
  link.setAttribute("aria-label", `${text}: see transaction ${hash.slice(0, 8)}`);
  item.append(text, link);
  return item;
}

function renderPool(id: "plain" | "guarded", loan: Loan | undefined) {
  const field = (name: string) => $(id).querySelector<HTMLElement>(`[data-field=${name}]`)!;
  const value = loan ? (loan.price === null ? null : loan.price * loan.collateral) : WORTH;
  const debt = loan?.debt ?? 2_000;
  const limit = value === null ? null : value * CREDIT;
  const wrong = value !== null && Math.abs(value - WORTH) > 40;

  $(id).dataset.state = value === null ? "hold" : wrong ? "wrong" : "right";
  setText(field("value"), value === null ? "On hold" : usd(value));
  setText(
    field("terms"),
    limit === null ? `Owes ${usd(debt)}` : `Owes ${usd(debt)}, may owe up to ${usd(limit)}`,
  );

  // The bar is what the loan may owe, the tick is what it owes. A log scale fits $665 and $26,600.
  const scale = (amount: number) => (Math.log(amount / 300) / Math.log(40_000 / 300)) * 100;
  field("gauge").style.setProperty("--limit", `${limit === null ? 0 : scale(limit)}%`);
  field("gauge").style.setProperty("--debt", `${scale(debt)}%`);

  const stamp = field("stamp");
  const text = stampFor(id);
  if (text) setText(stamp, text);
  stamp.hidden = !text;
}

function stampFor(id: "plain" | "guarded"): string {
  if (id === "plain") {
    if (state.first?.plain !== "went-through") return "";
    return isSplit() ? "In liquidation" : `${usd((state.view?.plain.debt ?? 0) - WORTH)} short`;
  }
  const { second } = state;
  return second && second.guarded !== "went-through" && second.guarded !== "other" ? "Holds" : "";
}

function setText(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}

drawSheet($("sheet"));
$("go").addEventListener("click", go);
$("over").addEventListener("click", () => {
  restart(state.kind);
  render();
});
$("kinds").addEventListener("change", (event) => {
  state.kind = (event.target as HTMLInputElement).value as SplitKind;
  render();
});
render();
