import {ticketPanel} from "./ticket-panel.ts";
import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./workspace.css";
import "./pool-page.css";
import { capturePool, replayPool, examples, type Observation } from "./pool-reader.ts";
import { proposalPanel } from "./proposal-panel.ts";
import { review, matrix, toCsv } from "./account-review.ts";
import { decimal, units } from "./exit-model.ts";
const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const say = (id: string, text: string) => {
  el(id).textContent = text;
};
const borrower = el("borrower") as HTMLSelectElement,
  rate = input("rate");
const nameAt = (i: number) => String.fromCharCode(65 + i);
let live = false,
  validUntil = 0;
const preset = el("presets") as HTMLSelectElement;
const pool = input("pool-id"),
  addresses = input("address-list"),
  stress = input("stress"),
  request = input("request");
const stamp = (n: number) => new Date(n * 1000).toISOString().slice(0, 19).replace("T", " ");
const short = (k: string) => k.slice(0, 6) + "…" + k.slice(-6);
const amount = (n: string) => n.replace(/\B(?=(\d{3})+\.)/g, ",");
const explorer = (id: string) => "https://stellar.expert/explorer/public/contract/" + id;
const field = (id: string) => el(id) as HTMLButtonElement;
let active: Observation | undefined;
const proposal = proposalPanel();
let version = 0;
for (const item of examples) preset.add(new Option(item.label, item.id));
preset.add(new Option("Other contract…", ""));
pool.value = preset.value;
function invalidate() {
  proposal.clear();
  active = undefined;
  live = false;
  field("export").disabled = true;
  say(
    "role",
    "The mainnet reader needs no permissions to inspect public positions. It cannot change a pool.",
  );
  version++;
  el("reading").hidden = true;
  field("run-pool").disabled = false;
  say("notice", "Read mainnet to check these inputs.");
}
preset.onchange = () => {
  pool.value = preset.value;
  addresses.value = "";
  invalidate();
  if (!pool.value) pool.focus();
};
pool.oninput = () => {
  preset.value = examples.find((e) => e.id === pool.value.trim())?.id ?? "";
  invalidate();
};
addresses.oninput = invalidate;

function row(id: string, cells: (string | Node)[]) {
  const tr = document.createElement("tr");
  for (const c of cells) {
    const td = document.createElement("td");
    td.append(c);
    tr.append(td);
  }
  el(id).append(tr);
}
function redraw() {
  proposal.clear();
  expire();
  if (!active) return;
  say("stress-value", stress.value + "%");
  field("export").disabled = true;
  say("rate-label", rate.value + "%");
  for (const id of ["own-room", "shared-room", "interest", "next", "proposed"]) say(id, "—");
  el("call").className = "risk";
  if (!borrower.value || !request.validity.valid || !/^\d{1,12}(?:\.\d{1,7})?$/.test(request.value)) {
    for (const row of el("positions").children) row.lastElementChild!.textContent = "—";
    say("local-check", "");
    say("call", "Check request");
    say("basis", "Enter a nonnegative amount with up to seven decimal places.");
    say("cap", "—");
    say("driver", "");
    el("bars").replaceChildren();
    field("boundary").disabled = true;
    return;
  }
  const { model: m } = replayPool(active, Number(stress.value) * 100, request.value);
  if (!m) return;
  const check = review(active, {
    account: borrower.value,
    requested: request.value,
    shockBps: m.shockBps,
    aprBps: Number(rate.value) * 100,
  });
  const q = check.request;
  proposal.set(active, live, q.account, q.requested, m.shockBps, Number(rate.value) * 100);
  field("export").disabled = false;
  field("boundary").disabled = q.decision === "HOLD";
  say("own-room", amount(q.accountRoom));
  say("shared-room", amount(q.sharedRoom));
  say("proposed", q.decision === "HOLD" ? "0 USDC available" : amount(q.proposed) + " USDC");
  say(
    "interest",
    units(q.reduction) > 0n
      ? "Funding " +
          amount(q.proposed) +
          " instead of " +
          amount(q.requested) +
          " USDC would cost suppliers " +
          amount(check.interest.grossForegone) +
          " USDC in gross interest over 30 days at " +
          rate.value +
          "% simple APR. This assumes the entire difference would otherwise earn interest."
      : "The cap removes no requested credit. Gross interest foregone over 30 days is 0 USDC at " +
          rate.value +
          "% simple APR.",
  );
  say("next", check.next);
  const focus = nameAt(borrower.selectedIndex);
  say("cap", amount(m.limit));
  say(
    "local-check",
    m.flagged +
      " of " +
      m.positions +
      " positions exceed their individual limit. A surplus in another account cannot cover a shortfall.",
  );
  m.accounts.forEach((p, i) => {
    el("positions").children[i].classList.toggle("chosen", p.account === q.account);
    const cell = el("positions").children[i].lastElementChild!;
    cell.textContent = amount(p.limit);
    cell.className = units(p.shortfall) > 0n ? "risk" : "";
  });
  say("driver", m.constraint === "VALUATION" ? "Limited by oracle value" : "Limited by shared exit");
  say(
    "call",
    q.decision === "HOLD"
      ? "Hold new credit"
      : q.decision === "LIMIT"
        ? "Reduce the request"
        : "Within screen",
  );
  el("call").className = q.decision === "WITHIN_SCREEN" ? "safe" : "risk";
  say(
    "basis",
    q.decision === "HOLD"
      ? units(m.limit) >= units(m.debt) && m.flagged
        ? "The aggregate clears by " +
          amount(decimal(units(m.limit) - units(m.debt))) +
          " USDC, yet " +
          m.flagged +
          " of " +
          m.positions +
          " accounts fall short by " +
          amount(m.deficit) +
          " USDC in total."
        : amount(m.deficit) + " USDC shortfall after checking each account and the combined sale."
      : q.decision === "LIMIT"
        ? (m.decision === "WITHIN_SCREEN" ? "The group passes. " : "") +
          "Borrower " +
          focus +
          " must reduce the request by " +
          amount(q.reduction) +
          " USDC. " +
          (q.constrainedBy === "ACCOUNT"
            ? "This account cannot use another borrower’s surplus."
            : "The combined limit binds.")
        : "Borrower " +
          focus +
          " fits both limits. Another " +
          amount(decimal(units(q.available) - units(q.requested))) +
          " USDC would remain for this account. No loan approved.",
  );
  const bars = el("bars");
  bars.replaceChildren();
  const max = Math.max(Number(m.exit), Number(m.valuation), Number(m.debt), 1);
  for (const [title, value] of [
    ["Oracle cap", m.valuation],
    ["Exit cap", m.exit],
    ["Debt", m.debt],
  ]) {
    const line = document.createElement("div"),
      bar = document.createElement("progress"),
      v = document.createElement("span");
    bar.setAttribute("aria-label", title);
    bar.max = max;
    bar.value = Number(value);
    v.textContent = amount(value);
    line.append(title, bar, v);
    bars.append(line);
  }
  field("boundary").onclick = () => {
    request.value = decimal(units(q.available) + 1n);
    redraw();
  };
}
borrower.onchange = redraw;
rate.oninput = redraw;
stress.oninput = redraw;
request.oninput = redraw;
const reset = () => {
  stress.value = "0";
  request.value = "10";
  rate.value = "10";
  borrower.selectedIndex = 0;
  redraw();
};
field("clear").onclick = reset;
field("isolate").onclick = () => {
  if (!active) return;
  for (let i = 0; i <= 100; i++) {
    const m = replayPool(active, i * 100).model;
    if (m?.flagged) {
      stress.value = String(i);
      redraw();
      break;
    }
  }
};
field("export").onclick = () => {
  expire();
  if (!active) return;
  const { model } = replayPool(active, Number(stress.value) * 100, request.value);
  const accountReview = model
    ? review(active, {
        account: borrower.value,
        requested: request.value,
        shockBps: model.shockBps,
        aprBps: Number(rate.value) * 100,
      })
    : undefined;
  const blob = new Blob(
    [JSON.stringify({ ...active, scenario: model, review: accountReview }, null, 2) + "\n"],
    {
      type: "application/json",
    },
  );
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "splitproof-" + active.pool + "-" + active.ledger + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
};
function show(s: Observation, saved: boolean) {
  const r = replayPool(s);
  active = s;
  live = !saved;
  validUntil = Math.min(s.at + 60, (r.prices?.at ?? s.at) + 900);
  const admin = r.admin
    ? "Pool administrator at this ledger · " + r.admin
    : "No administrator identified in this observation.";
  say("authority", admin);
  say("role", r.name + " · " + admin + " This read grants no authority to SplitProof.");
  borrower.replaceChildren();
  say("network", r.family.name + " · Ledger " + r.ledger.toLocaleString("en-US") + " · Status " + r.status);
  say("pool-name", r.name);
  for (const [key, value] of [
    ["explore-pool", r.pool],
    ["factory", r.family.factory],
    ["oracle", r.oracle],
  ]) {
    const a = el(key) as HTMLAnchorElement;
    a.href = explorer(value);
    a.title = value;
  }
  el("model").hidden = !r.model;
  el("no-model").hidden = !!r.model;
  field("export").disabled = false;
  if (!r.model) {
    say("hold-reason", r.reason ?? "Unavailable");
    request.value = "0";
    stress.value = "0";
  } else {
    const m = r.model;
    say("debt", amount(m.debt));
    say("sample", m.positions + " qualifying · " + amount(m.xlm) + " XLM");
    say("joint", amount(m.together));
    const diff = units(m.separate) - units(m.together);
    say(
      "gap",
      diff === 0n
        ? "Same as individual quotes"
        : decimal(diff < 0n ? -diff : diff) + (diff < 0n ? " above" : " below") + " separate quotes",
    );
    el("positions").replaceChildren();
    for (const p of r.positions) {
      const link = document.createElement("a");
      const label = nameAt(borrower.length) + " · " + short(p.account);
      borrower.add(new Option(label, p.account));
      link.textContent = label + " ↗";
      link.title = p.account;
      link.href =
        "https://stellar.expert/explorer/public/" +
        (p.account.startsWith("G") ? "account/" : "contract/") +
        p.account;
      row("positions", [link, amount(p.xlm), amount(p.debt), amount(p.quote), "—"]);
    }
    row("positions", ["Separate totals", amount(m.xlm), amount(m.debt), amount(m.separate), "—"]);
    say(
      "price-age",
      "Oracle · " +
        r.prices!.ratio +
        " USDC / XLM · Oldest price " +
        stamp(r.prices!.at) +
        " UTC · " +
        (r.at - r.prices!.at) +
        " s old at observation. The XLM and USDC feed reads may differ by up to three ledgers from the positions.",
    );
    say(
      "assumptions",
      "The limit uses the smaller of the stressed oracle and exit caps. Position balances and route quotes share ledger " +
        r.ledger.toLocaleString("en-US") +
        ". The order on testnet does not back this market.",
    );
    reset();
    if (!active) return;
  }
  el("reserves").replaceChildren();
  for (const [name, item] of [
    ["XLM", r.a],
    ["USDC", r.b],
  ] as const)
    if (item)
      row("reserves", [
        name + (item.enabled ? "" : " · disabled"),
        amount(item.supplied),
        amount(item.borrowed),
        stamp(item.updated),
      ]);
  say(
    "scope",
    r.reserves.length +
      " reserves registered. Showing XLM and USDC where listed. " +
      s.accounts.length +
      " public accounts checked, " +
      r.excluded.length +
      " outside this screen. " +
      (r.excluded.length ? "Excluded accounts can hold other assets." : ""),
  );
  say(
    "proof",
    "Pool " +
      r.pool +
      " · Program " +
      r.family.hash +
      " · Backstop " +
      r.family.backstop +
      ". Factory membership and program hash matched in the RPC response. Exported observations are unsigned. Recheck the same contract before using this information.",
  );
  say(
    "notice",
    (saved ? "Recorded example" : "Mainnet snapshot") +
      " · " +
      stamp(r.at) +
      " UTC · " +
      (saved
        ? "Use Read mainnet for a new observation."
        : "Valid for up to 60 seconds. Balances may change."),
  );
  el("reading").hidden = !active;
}
async function read(saved: boolean) {
  invalidate();
  const ticket = version;
  const id = pool.value.trim();
  field("run-pool").disabled = true;
  const tell = (msg: string) => {
    if (ticket === version) say("notice", msg);
  };
  tell(saved ? "Loading the recorded mainnet example…" : "Contacting Stellar RPC…");
  try {
    const data: Observation = saved
      ? await (await fetch("./pools/screen-" + id + ".json")).json()
      : await capturePool(id, addresses.value.split(/[\s,]+/).filter(Boolean), tell);
    if (ticket === version) {
      if (data.pool !== id) throw Error("Unexpected pool");
      show(data, saved);
    }
  } catch (err) {
    tell(
      "No result · " +
        (err instanceof Error ? err.message.slice(0, 145).replace(/\.?$/, ".") : "Data unavailable") +
        " Check the address or try a recorded example.",
    );
  } finally {
    if (ticket === version) field("run-pool").disabled = false;
  }
}
function example() {
  preset.value = examples.find((e) => e.id === pool.value.trim())?.id ?? examples[0].id;
  pool.value = preset.value;
  addresses.value = "";
  return read(true);
}
field("reset-reader").onclick = example;
(el("inspect") as HTMLFormElement).onsubmit = (e) => {
  e.preventDefault();
  void read(false);
};
const initialExample = example();
function expire() {
  if (live && active && Math.floor(Date.now() / 1000) >= validUntil) {
    invalidate();
    say("notice", "The route or price has expired. Read mainnet again for fresh data.");
  }
}
setInterval(expire, 1000);
document.addEventListener("visibilitychange", expire);
async function study() {
  const snapshots: Observation[] = await Promise.all(
    ["screen-" + examples[0].id, "fixed-66293898"].map(async (file) =>
      (await fetch("./pools/" + file + ".json")).json(),
    ),
  );
  if (
    snapshots.some(
      (s, i) =>
        s.ledger !== [66293714, 66293898][i] ||
        s.pool !== examples[0].id ||
        s.accounts.join() !== snapshots[0].accounts.join(),
    )
  )
    throw Error("Study sample changed");
  const data = matrix(snapshots);
  if (data.length !== 48) throw Error("Incomplete study");
  const paint = () => {
    const subset = data.filter((r) => r.shockBps === Number(input("study-shock").value));
    el("cases").replaceChildren();
    const changes = subset.filter((r) => r.group !== r.decision).length;
    const holds = subset.filter((r) => r.decision === "HOLD").length;
    say(
      "study-verdict",
      changes +
        " of 24 decisions change. " +
        (holds
          ? holds + " requests pause under both rules because B has a deficit."
          : "A needs a smaller loan at 10 and 20 USDC. C exceeds its margin at 20."),
    );
    for (let i = 0; i < subset.length; i += 4) {
      const r = subset[i];
      row("cases", [
        r.ledger.toLocaleString("en-US") + " · " + r.borrower,
        ...subset.slice(i, i + 4).map((v) => {
          const cell = document.createElement("span");
          cell.textContent =
            v.decision === "HOLD" ? "Hold" : units(v.extraRestricted) > 0n ? v.extraRestricted : "0";
          if (units(v.extraRestricted) > 0n) cell.className = "risk";
          return cell;
        }),
      ]);
    }
  };
  input("study-shock").onchange = paint;
  paint();
  field("csv").disabled = false;
  field("csv").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toCsv(data)], { type: "text/csv" }));
    a.download = "splitproof-48-requests.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
}
void study().catch(() =>
  say("study-verdict", "Unable to reproduce both observations. No comparison available."),
);
// The account panel above the receipt grows after the recorded book loads.
const initialHash = location.hash;
void Promise.all([initialExample, ticketPanel(), document.fonts.ready]).then(() => {
  if (location.hash === initialHash && ["#ticket", "#proposal", "#history", "#study", "#control"].includes(initialHash))
    document.getElementById(initialHash.slice(1))?.scrollIntoView({ block: "start" });
});
