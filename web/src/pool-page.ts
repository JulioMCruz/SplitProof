import "@fontsource-variable/manrope/wght.css";
import "./home.css";
import "./workspace.css";
import "./pool-page.css";
import { capturePool, replayPool, examples, type Observation } from "./pool-reader.ts";
import { decimal, units } from "./exit-model.ts";
const el = (id: string) => document.getElementById(id)!;
const input = (id: string) => el(id) as HTMLInputElement;
const say = (id: string, text: string) => {
  el(id).textContent = text;
};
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
let version = 0;
for (const item of examples) preset.add(new Option(item.label, item.id));
preset.add(new Option("Other contract…", ""));
pool.value = preset.value;
function invalidate() {
  active = undefined;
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
  if (!active) return;
  say("stress-value", stress.value + "%");
  field("export").disabled = true;
  if (!request.validity.valid || !/^\d{1,12}(?:\.\d{1,7})?$/.test(request.value)) {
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
  field("export").disabled = false;
  field("boundary").disabled = m.decision === "HOLD";
  say("cap", amount(m.limit));
  say(
    "local-check",
    m.flagged +
      " of " +
      m.positions +
      " positions exceed their individual limit. A surplus in another account cannot cover a shortfall.",
  );
  m.accounts.forEach((p, i) => {
    const cell = el("positions").children[i].lastElementChild!;
    cell.textContent = amount(p.limit);
    cell.className = units(p.shortfall) > 0n ? "risk" : "";
  });
  say("driver", m.constraint === "VALUATION" ? "Limited by oracle value" : "Limited by shared exit");
  say(
    "call",
    m.decision === "HOLD"
      ? "Hold new credit"
      : m.decision === "LIMIT"
        ? "Reduce the request"
        : "Within screen",
  );
  el("call").className = m.decision === "WITHIN_SCREEN" ? "safe" : "risk";
  say(
    "basis",
    m.decision === "HOLD"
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
      : amount(m.room) + " USDC of modeled room above existing debt. No loan approved.",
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
    request.value = decimal(units(m.room) + 1n);
    redraw();
  };
}
stress.oninput = redraw;
request.oninput = redraw;
const reset = () => {
  stress.value = "0";
  request.value = "0";
  redraw();
};
field("clear").onclick = reset;
field("isolate").onclick = () => {
  if (!active) return;
  request.value = "0";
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
  if (!active) return;
  const { model } = replayPool(active, Number(stress.value) * 100, request.value);
  const blob = new Blob([JSON.stringify({ ...active, scenario: model }, null, 2) + "\n"], {
    type: "application/json",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "splitproof-" + active.pool + "-" + active.ledger + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
};
function show(s: Observation, saved: boolean) {
  const r = replayPool(s);
  active = s;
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
      link.textContent = short(p.account) + " ↗";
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
        " UTC. The XLM and USDC feed reads may differ by up to three ledgers from the positions.",
    );
    say(
      "assumptions",
      "The limit uses the smaller of the stressed oracle and exit caps. Position balances and route quotes share ledger " +
        r.ledger.toLocaleString("en-US") +
        ". The order on testnet does not back this market.",
    );
    reset();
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
      (saved ? "Use Read mainnet for a new observation." : "Balances may change after this ledger."),
  );
  el("reading").hidden = false;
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
  void read(true);
}
field("reset-reader").onclick = example;
(el("inspect") as HTMLFormElement).onsubmit = (e) => {
  e.preventDefault();
  void read(false);
};
example();
