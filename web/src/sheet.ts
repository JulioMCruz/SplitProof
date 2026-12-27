// Draws the shares a pool counted. One square is one share. Yellow was counted, an empty square
// was missed, a crossed one does not exist and a grey one is waiting for a price.

import type { Frame } from "./run.ts";
import type { SplitKind } from "./stage.ts";

/** Each pool holds 10 tokens, and every token starts as one share. */
export const TOKENS = 10;
const COLUMNS = 5;

export const usd = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`;

/** Each token is four squares that touch. They come apart when the split takes effect. */
export function layOut(host: HTMLElement) {
  for (let index = 0; index < TOKENS; index++) {
    const token = document.createElement("div");
    token.className = "token";
    token.style.setProperty("--col", String(index % COLUMNS));
    token.style.setProperty("--row", String(Math.floor(index / COLUMNS)));
    token.append(document.createElement("span"));
    for (let part = 0; part < 4; part++) token.append(document.createElement("i"));
    host.append(token);
  }
}

export function drawSheet(
  host: HTMLElement,
  kind: SplitKind,
  now: Frame,
  pool: "plain" | "guarded",
) {
  const changed = now.sharesPerToken !== 1;
  host.classList.toggle("split", changed && kind === "split");
  host.classList.toggle("reverse", changed && kind === "reverse");
  host.classList.toggle("hold", now[pool].value === null);
  host.querySelectorAll("span").forEach((label, index) => {
    const gone = changed && kind === "reverse" && index > 0;
    label.textContent = gone ? "×" : usd(now.sharePrice);
  });
}
