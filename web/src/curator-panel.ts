import { decide, impact, audit, type Action, type Entry } from "./decision-log.ts";
import { units } from "./exit-model.ts";
import type { ProposalFile, ProposalIntent } from "../../sdk/src/proposal.ts";

type Book = { keys: CryptoKeyPair; entries: Entry[] };
function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("splitproof-curator-v1", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("book");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function read(db: IDBDatabase) {
  return new Promise<Book | undefined>((resolve, reject) => {
    const req = db.transaction("book").objectStore("book").get("ledger");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function append(db: IDBDatabase, book: Book) {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("book", "readwrite"),
      store = tx.objectStore("book"),
      req = store.get("ledger");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(Error("Storage changed or unavailable. Reload before signing again."));
    req.onsuccess = () => {
      const prev = req.result as Book | undefined;
      if (
        (prev?.entries.length ?? 0) !== book.entries.length - 1 ||
        prev?.entries.at(-1)?.signature !== book.entries.at(-2)?.signature
      ) {
        tx.abort();
        return;
      }
      store.put(book, "ledger");
    };
  });
}
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const say = (id: string, value: string) => {
  el(id).textContent = value;
};
export function curatorPanel(download: (data: object, name: string) => void) {
  const action = el("decision-action") as HTMLSelectElement,
    amount = el("decision-amount") as HTMLInputElement,
    reason = el("decision-reason") as HTMLInputElement,
    save = button("decision-save");
  const db = database();
  let active: { file: ProposalFile; intent: ProposalIntent } | undefined,
    busy = false;
  function preview() {
    save.disabled = true;
    if (!active) return;
    const p = active.file.proposal;
    if (p.expiresAt && Date.now() >= p.expiresAt * 1000) {
      say("decision-impact", "Expired. Request a fresh reading.");
      return;
    }
    try {
      const v = impact(active.file, action.value as Action, amount.value);
      say(
        "decision-impact",
        v.withheld +
          " USDC withheld · " +
          v.interest30d +
          " USDC estimated gross interest forgone over 30 days at " +
          p.intent.aprBps / 100 +
          "% APR",
      );
      save.disabled = busy || !reason.value.trim();
    } catch (err) {
      say("decision-impact", (err as Error).message);
    }
  }
  function change() {
    const q = active?.file.proposal.result.request;
    amount.readOnly = action.value !== "REDUCE";
    amount.value =
      action.value === "REJECT"
        ? "0"
        : action.value === "ACCEPT"
          ? (q?.requested ?? "")
          : q?.proposed === q?.requested
            ? ""
            : (q?.proposed ?? "");
    preview();
  }
  async function show() {
    const book = await read(await db);
    el("decision-list").replaceChildren();
    el("history-tools").hidden = true;
    if (!book) {
      say("history-state", "No decisions on this device. Get a signed proposal to record one.");
      return;
    }
    const { keys, entries } = book;
    const checkpoint = await audit(entries, keys.publicKey);
    const publicKey = await crypto.subtle.exportKey("jwk", keys.publicKey);
    for (const { file, row } of [...entries].reverse()) {
      const tr = document.createElement("tr"),
        p = file.proposal;
      for (const v of [
        "#" + row.index + " · " + new Date(row.at * 1000).toISOString().slice(0, 19).replace("T", " "),
        p.intent.mode === "example" ? "Example" : "Mainnet",
        p.intent.account.slice(0, 5) + "…" + p.intent.account.slice(-5) + " · " + p.ledger,
        row.action,
        p.intent.amount,
        row.amount,
        row.interest30d,
        row.reason,
      ]) {
        const td = tr.insertCell();
        td.textContent = v;
      }
      el("decision-list").append(tr);
    }
    say("history-state", entries.length + " verified locally · signatures and sequence match");
    say("history-head", "Last digest · " + checkpoint.head);
    el("history-tools").hidden = false;
    button("history-export").onclick = () =>
      download({ kind: "splitproof-decisions-v1", entries, checkpoint }, "decisions-" + entries.length);
    button("history-key").onclick = () => download(publicKey, "curator-public");
    button("history-pin").onclick = () => download(checkpoint, "checkpoint-" + entries.length);
  }
  const unavailable = () =>
    say("history-state", "Local history unavailable or verification failed. No records were overwritten.");
  void show().catch(unavailable);
  action.onchange = change;
  amount.oninput = preview;
  reason.oninput = preview;
  save.onclick = async () => {
    if (!active || busy) return;
    const current = active;
    const values = [action.value as Action, amount.value, reason.value] as const;
    busy = true;
    preview();
    try {
      const store = await db;
      const book: Book = (await read(store)) ?? {
        keys: (await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"])) as CryptoKeyPair,
        entries: [],
      };
      await audit(book.entries, book.keys.publicKey);
      const entry = await decide(current.file, current.intent, ...values, book.entries, book.keys.privateKey);
      book.entries.push(entry);
      await audit(book.entries, book.keys.publicKey);
      if (current !== active) return;
      if (entry.file.proposal.expiresAt && Date.now() >= entry.file.proposal.expiresAt * 1000)
        throw Error("Proposal expired.");
      await append(store, book);
      if (current === active) {
        active = undefined;
        el("decision-form").hidden = true;
        say("decision-state", "Signed and saved on this device. See decision history below.");
      }
      await show().catch(unavailable);
    } catch (e) {
      if (current === active) say("decision-state", (e as Error).message || "Unable to sign locally.");
    } finally {
      busy = false;
      preview();
    }
  };
  return {
    clear() {
      active = undefined;
      el("decision-form").hidden = true;
      say("decision-state", "");
      save.disabled = true;
    },
    expire: preview,
    set(file: ProposalFile, intent: ProposalIntent) {
      active = { file, intent };
      const q = file.proposal.result.request;
      action.options[0].disabled = q.requested !== q.proposed;
      action.options[1].disabled = units(q.proposed) === 0n || units(q.requested) <= 1n;
      action.value = units(q.proposed) === 0n ? "REJECT" : q.requested === q.proposed ? "ACCEPT" : "REDUCE";
      reason.value = "";
      el("decision-form").hidden = false;
      change();
    },
  };
}
