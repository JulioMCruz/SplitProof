// Draws the shares a pool counted, ten tokens of up to eight shares each. Yellow was counted, an empty
// one was missed, a crossed one does not exist, a grey one is waiting for a price and a black one is lost.

import { erred, lost, real, settled, since, type Frame, type Run } from "./run.ts";
import { AFTER, TOKENS, type Pool, type Story } from "./stage.ts";
import { usd } from "./words.ts";

const COLUMNS = 5;
/** Shares side by side in one token. */
const ACROSS = 4;

/** Each token is eight pieces that touch. They come apart when the split takes effect. */
export function layOut(host: HTMLElement) {
  for (let index = 0; index < TOKENS; index++) {
    const token = document.createElement("div");
    token.className = "token";
    token.style.setProperty("--col", String(index % COLUMNS));
    token.style.setProperty("--row", String(Math.floor(index / COLUMNS)));
    token.append(document.createElement("span"));
    for (let part = 0; part < AFTER.shares; part++) token.append(document.createElement("i"));
    host.append(token);
  }
}

export function drawSheet(host: HTMLElement, now: Frame, pool: Pool, run: Run) {
  const { value } = now[pool];
  const { story } = run;
  const off = value === null ? 0 : misses(value, now, story);
  host.classList.toggle("split", story !== "crash" && since("changed", now));
  host.classList.toggle("hold", value === null);
  host.classList.toggle("missed", off < 0);
  host.classList.toggle("extra", off > 0);
  for (const label of host.querySelectorAll("span")) label.textContent = usd(now.sharePrice);

  const across = COLUMNS * ACROSS;
  const wrong = settled(pool, now, story) && erred(pool, run);
  const kept = wrong ? Math.round(across * covered(pool, now, run)) : across;
  host.querySelectorAll(".token").forEach((token, index) => {
    token.querySelectorAll("i").forEach((share, part) => {
      const column = (index % COLUMNS) * ACROSS + (part % ACROSS);
      share.classList.toggle("lost", column >= kept);
    });
  });
}

/** How much of the sheet is still good: the covered part of a loan, or nothing of a stock on sale. */
function covered(pool: Pool, now: Frame, run: Run): number {
  if (run.story === "crash") return 1;
  return run.story === "count-first" ? 1 - lost(pool, now, run) / now[pool].debt : 0;
}

/** How far a value is from the real one: under it, over it, or 0 when it is right. */
export function misses(value: number, now: Frame, story: Story): number {
  const off = value / real(now, story).value - 1;
  return Math.abs(off) < 0.01 ? 0 : off;
}
