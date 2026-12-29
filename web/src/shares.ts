import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./shares.css";
import type { Holding } from "./holdings.ts";
import { STOCK_ISSUER } from "./issuers.ts";
import { lastNight } from "./night.ts";
import {
  adds,
  agree,
  dayOf,
  dollars,
  fullMonth,
  inFull,
  inYear,
  missing,
  money,
  monthOf,
  onBar,
  plain,
  sharesOf,
  since,
  whole,
  wrong,
} from "./shares-words.ts";
import {
  BadAddress,
  NoAccount,
  balancesOf,
  missed,
  others,
  paidOn,
  statement,
  table,
  total,
  type Month,
  type Night,
  type Statement,
} from "./statement.ts";

const EXPLORER = "https://stellar.expert/explorer/public";
/** Months or nights on the list before somebody asks for all, and months on the chart. */
const FEW = 7;
const MONTHS = 14;
const DAY = 24 * 3_600_000;
/** After this long without the stock tokens, the page says why. In milliseconds. */
const SLOW = 8_000;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const field = $<HTMLInputElement>("address");
const SECTIONS = ["paid", "stocks"] as const;

/** The last question asked. An answer to an older one is left out. */
let asked = 0;
let told: Statement | null = null;
let view: "months" | "nights" = "months";
let list: "few" | "all" | "others" = "few";
let file = "";

const READ = "Read from Stellar's main network just now.";
const say = (words: string) => ($("say").textContent = words);

function hide() {
  for (const id of SECTIONS) $(id).hidden = true;
}

async function show(address: string, who = "") {
  const turn = ++asked;
  const mistake = wrong(address);
  hide();
  if (mistake) {
    // A secret key does not stay on the screen or in the link.
    if (address.startsWith("S")) field.value = "";
    history.replaceState(null, "", location.pathname);
    say(mistake);
    field.focus();
    return;
  }
  field.value = address;
  // A link that opens the same account again. What comes after "#" is never sent to a server.
  history.replaceState(null, "", `#${address}`);
  say("Reading this account from Stellar…");
  try {
    const balances = await balancesOf(address);
    // The code that asks the contracts is large, and most accounts hold none of these tokens.
    const stocks = balances.some(({ asset_issuer }) => asset_issuer === STOCK_ISSUER)
      ? import("./holdings.ts").then(({ holdings }) => holdings(balances))
      : Promise.resolve([]);
    // The dividends do not wait for them.
    stocks.catch(() => {});
    const found = await statement(address, balances, (count) => {
      if (turn === asked && count > 0) say(`Reading this account from Stellar… ${count} nights so far.`);
    });
    if (turn !== asked) return;
    told = found;
    [view, list] = ["months", "few"];
    const done = [who, READ].join(" ").trim();
    if (found.nights.length > 0) {
      renderPaid(found);
      void compare(found, turn);
      say(done);
    }
    const slow = setTimeout(() => {
      if (turn === asked) say("Stellar testnet is slow right now. Still reading its stock tokens…");
    }, SLOW);
    const held = await stocks.finally(() => clearTimeout(slow));
    if (turn !== asked) return;
    if (held.length > 0) renderStocks(held);
    if (found.nights.length > 0) return void say(done);
    if (found.shares > 0n) say("This account holds BENJI, and its first dividend has not arrived yet.");
    else if (held.length > 0) say("This account holds no BENJI today. These are its stock tokens.");
    else say("This account holds no BENJI today, and none of the 47 stock tokens on Stellar.");
  } catch (error) {
    if (turn !== asked) return;
    if (error instanceof BadAddress) say("One of its letters is wrong. Copy the address again.");
    else if (error instanceof NoAccount) say("Stellar's main network has no account with this address.");
    else {
      console.warn(error);
      say("Stellar did not answer. Try again in a moment.");
    }
  }
}

function renderPaid({ shares, nights, months: all, whole: complete }: Statement) {
  const last = nights[0]!;
  const year = inYear(nights);
  $("total").textContent = dollars(total(nights));
  $("since").textContent = `${since(nights, complete)}.`;
  $("last-day").textContent = Date.now() - last.paid < DAY ? "Last night" : dayOf(last.date);
  $("last").textContent = dollars(last.amount);
  $("year").textContent = `In ${year.year}`;
  $("year-paid").textContent = dollars(year.amount);
  $("held").textContent = `${sharesOf(shares)} BENJI`;
  $("lost").textContent = dollars(total(nights));

  const months = all.slice(-MONTHS);
  const most = months.reduce((top, { amount }) => (amount > top ? amount : top), 1n);
  const open = months.map((month) => !whole(month, nights));
  $("months").replaceChildren(
    ...months.map(({ month, amount, nights: count }, index) => {
      const item = document.createElement("li");
      item.classList.toggle("open", open[index]);
      item.title = `${dollars(amount)} in ${count} ${count === 1 ? "payment" : "payments"}`;
      const [bar, name, paid, line] = ["div", "span", "b", "i"].map((tag) => document.createElement(tag));
      bar!.className = "bar";
      paid!.textContent = onBar(amount);
      line!.style.setProperty("--part", `${Number((amount * 10_000n) / most) / 10_000}`);
      name!.textContent = monthOf(month, index === 0);
      bar!.append(paid!, line!);
      item.append(bar!, name!);
      return item;
    }),
  );
  $("striped").hidden = !open.includes(true);

  const words = agree(nights);
  $("agree").textContent = words.say;
  $("other").textContent = words.other;
  URL.revokeObjectURL(file);
  file = URL.createObjectURL(new Blob([table(nights)], { type: "text/csv" }));
  $<HTMLAnchorElement>("save").href = file;
  $("save").querySelector("span")!.textContent = complete ? "Download all payments" : "Download these payments";
  $("adds").textContent = adds(all, complete);
  renderList();
  $("paid").hidden = false;
}

/** Looks at what the fund did on the days that paid nothing here. The rest of the page does not wait. */
async function compare({ quiet }: Statement, turn: number) {
  $("missed").textContent = "Looking for nights that are missing…";
  try {
    const days = await missed(quiet);
    if (turn === asked) $("missed").textContent = missing(days, quiet.length);
  } catch (error) {
    console.warn(error);
    if (turn === asked) $("missed").textContent = "Stellar did not answer about the nights that could be missing.";
  }
}

function renderList() {
  const { months, nights } = told!;
  const byMonth = view === "months";
  const every: (Month | Night)[] = byMonth ? months.toReversed() : list === "others" ? others(nights) : nights;
  const some = list === "few" ? every.slice(0, FEW) : every;
  for (const input of $("lists").querySelectorAll("input")) input.checked = input.value === view;
  $("list-name").textContent = byMonth
    ? "Month by month"
    : list === "others"
      ? "Paid on another number of shares"
      : "Every dividend";
  $("by-month").hidden = !byMonth;
  $("by-night").hidden = byMonth;
  $(byMonth ? "months-held" : "nights").replaceChildren(
    ...some.map((one) => ("month" in one ? monthRow(one) : row(one))),
  );
  const { see } = agree(nights);
  $("see").hidden = !see || list === "others";
  $("see").querySelector("span")!.textContent = see;
  const all = $("all");
  all.hidden = list !== "others" && every.length <= FEW;
  all.textContent = list === "few" ? `Show all ${every.length}` : `Show the last ${Math.min(FEW, (byMonth ? months : nights).length)}`;
}

function monthRow({ month, start, more, amount, less, end }: Month): HTMLTableRowElement {
  const line = document.createElement("tr");
  const name = document.createElement("th");
  name.scope = "row";
  name.textContent = fullMonth(month);
  const some = (sign: string, moved: bigint) => (moved === 0n ? "0" : `${sign}${sharesOf(moved)}`);
  line.append(
    name,
    cell(sharesOf(start), "At the start"),
    cell(some("+", more), "Bought or received"),
    cell(`+${inFull(amount)}`, "Dividends"),
    cell(some("−", less), "Sold or sent"),
    cell(sharesOf(end), "At the end"),
  );
  line.classList.toggle("still", more === 0n && less === 0n);
  return line;
}

function row(night: Night): HTMLTableRowElement {
  const line = document.createElement("tr");
  const day = document.createElement("th");
  day.scope = "row";
  day.textContent = dayOf(night.date);
  const held = cell(sharesOf(night.held), "Shares held");
  if (list === "others") {
    const paid = document.createElement("small");
    paid.textContent = `paid on ${sharesOf(paidOn(night))}`;
    held.append(paid);
  }
  const link = document.createElement("a");
  Object.assign(link, { href: `${EXPLORER}/tx/${night.hash}`, target: "_blank", rel: "noreferrer" });
  link.textContent = "See it";
  link.ariaLabel = `See the payment of ${dayOf(night.date)} on Stellar`;
  const last = cell("", "");
  last.append(link);
  line.append(day, held, cell(`${night.percent}%`, "The fund's rate"), cell(dollars(night.amount), "Paid"), last);
  return line;
}

function cell(words: string, side: string): HTMLTableCellElement {
  const box = document.createElement("td");
  box.textContent = words;
  if (side) box.dataset.side = side;
  return box;
}

function renderStocks(held: Holding[]) {
  $("held-stocks").replaceChildren(
    ...held.map(({ stock, tokens, each, next, worth }) => {
      const line = document.createElement("tr");
      const name = document.createElement("th");
      name.scope = "row";
      name.textContent = stock.symbol;
      name.title = stock.name;
      const change = next
        ? `${plain(next.each)} shares from ${dayOf(new Date(next.at).toISOString().slice(0, 10))}`
        : "None announced";
      line.append(
        name,
        cell(plain(tokens), "Tokens held"),
        cell(plain(each), "Shares in one"),
        cell(plain(tokens * each), "Shares"),
        cell(worth === null ? "No price now" : money(tokens * worth), "Worth now"),
        cell(change, "Next change"),
      );
      line.classList.toggle("still", !next);
      return line;
    }),
  );
  const priced = held.filter(({ worth }) => worth !== null);
  const sum = priced.reduce((all, { tokens, worth }) => all + tokens * worth!, 0);
  const rest = held.length - priced.length;
  $("worth").textContent =
    priced.length === 0 ? "" : `Worth ${money(sum)} now${rest ? `, without the ${rest} that have no price` : ""}.`;
  $("stocks").hidden = false;
}

/** The account that received the largest payment last night. Nobody's address is written in this code. */
async function example() {
  const turn = ++asked;
  hide();
  say("Looking for the account that received the largest payment last night…");
  try {
    const { to } = await lastNight();
    if (turn === asked) await show(to, "This account received the largest payment last night.");
  } catch (error) {
    console.warn(error);
    if (turn === asked) say("Stellar did not answer. Try again in a moment.");
  }
}

async function wallet() {
  const turn = ++asked;
  say("Varial asks if you want to share your address. Nothing is signed.");
  try {
    const { walletAddress } = await import("./wallet.ts");
    const address = await walletAddress();
    if (turn === asked) await show(address);
  } catch (error) {
    if (turn === asked) say(error instanceof Error ? error.message : "Varial did not answer.");
  }
}

$("look").addEventListener("submit", (event) => {
  event.preventDefault();
  void show(field.value.trim());
});
$("example").addEventListener("click", () => void example());
$("wallet").addEventListener("click", () => void wallet());
$("see").addEventListener("click", () => {
  [view, list] = ["nights", "others"];
  renderList();
  $("list-name").scrollIntoView({ block: "start" });
});
$("lists").addEventListener("change", (event) => {
  view = (event.target as HTMLInputElement).value === "months" ? "months" : "nights";
  list = "few";
  renderList();
});
$("all").addEventListener("click", () => {
  list = list === "few" ? "all" : "few";
  renderList();
});

/** What a link asks for: an account, or the example. */
function follow() {
  const next = location.hash.slice(1);
  if (next === "example") void example();
  else if (next && next !== field.value) void show(next);
}
follow();
addEventListener("hashchange", follow);
