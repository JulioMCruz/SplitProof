// Light or dark. The page starts light, and remembers what the visitor chose. It runs before the page is
// painted, so nobody sees the other theme first.
{
  const root = document.documentElement;
  const KEY = "splitproof-theme";
  const show = (dark) => {
    root.dataset.theme = dark ? "dark" : "light";
    document.querySelector("meta[name=theme-color]").content = dark ? "#0b151c" : "#14212b";
    document.getElementById("theme")?.setAttribute("aria-checked", String(dark));
  };
  // A browser can refuse to remember. Then the switch still works, until the page closes.
  let dark = false;
  try {
    dark = localStorage.getItem(KEY) === "dark";
  } catch {}
  show(dark);
  addEventListener("DOMContentLoaded", () => {
    show(dark);
    document.getElementById("theme").addEventListener("click", () => {
      dark = !dark;
      show(dark);
      try {
        localStorage.setItem(KEY, dark ? "dark" : "light");
      } catch {}
    });
  });
}

// The navigation remains in tab order on wide screens. On mobile, return
// focus to the trigger when Escape closes the navigation.
addEventListener("DOMContentLoaded", () => {
  const toggle = document.getElementById("navigation-toggle");
  const nav = document.getElementById("navigation");
  const close = () => {
    nav.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
  };
  toggle.addEventListener("click", () => {
    if (nav.classList.contains("is-open")) return close();
    nav.classList.add("is-open");
    toggle.setAttribute("aria-expanded", "true");
    nav.querySelector("a").focus();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && nav.classList.contains("is-open")) {
      close();
      toggle.focus();
    }
  });
  for (const type of ["click", "focusin"]) {
    document.addEventListener(type, event => {
      if (!nav.contains(event.target) && !toggle.contains(event.target)) close();
    });
  }
  matchMedia("(max-width: 68rem)").addEventListener("change", close);
});

// A deterministic path through recorded evidence. Starting the tour never signs
// or submits a transaction, nor does it trigger a new simulation.
addEventListener("DOMContentLoaded", () => {
  const allStops = [
    ["./","A stale price turns $7,193 of collateral into $60,413. Compare the two decisions."],
    ["./mainnet.html","Inspect the real trade 14 seconds after the split. The loans are simulated locally."],
    ["./operators.html#alert-replay","Step from the first alert to the loan at +195 seconds in this separate testnet run."],
    ["./history.html#early","Open the testnet loan and repayment receipts. The hold starts before expiry."],
    ["./mainnet.html#recovery","Check all four batches. The repeat found zero records due."],
    ["./mainnet.html#impact","Turn the source off to see when a retry cannot help."],
    ["./operators.html#demand","Select a market to inspect its token. External borrowing measures demand."],
    ["./operators.html#qqq","Try a read-only capacity check, then export the result for review."]
  ];
  const params = new URLSearchParams(location.search);
  const short = params.has("pitch");
  const key = short ? "pitch" : "guide";
  const stops = short ? [
    ["./","Stellar testnet · Recorded loan with test tokens. No real funds lost."],
    ["./mainnet.html","Mainnet swap · Local loan simulation. The trade is real, the debt is modeled."],
    ["./mainnet.html#recovery","Stellar testnet · A separate, accelerated recovery drill. Inspect the contract and receipts."],
    ["./operators.html#qqq","QQQ · Compare $35,000 and $50,000 before expiry, on hold and after recovery. Check the live report separately."]
  ] : allStops;
  const current = Number(params.get(key)) - 1;
  if (!Number.isInteger(current) || !stops[current]) return;
  const path = (index) => {
    const target = new URL(stops[index][0], location.href);
    target.searchParams.set(key, String(index + 1));
    return target;
  };
  const target = path(current);
  if (location.pathname !== target.pathname || location.hash !== target.hash) return;
  const bar = document.createElement("aside");
  bar.className = "route";
  bar.setAttribute("aria-label","Guided demo");
  const line = document.createElement("div");
  line.className = "wrap";
  const link = (url, name, cls = "") => {
    const a = document.createElement("a");
    a.href = url;
    a.textContent = name;
    a.className = cls;
    return a;
  };
  const count = document.createElement("b");
  count.textContent = (current + 1) + " / " + stops.length;
  const hint = document.createElement("span");
  hint.className = "hint";
  hint.textContent = stops[current][1];
  const brand = document.querySelector(".appbar .brand").cloneNode(true);
  line.append(brand, count, hint);
  if (current) line.append(link(path(current - 1),"Back"));
  const more = current < stops.length - 1;
  line.append(link(more ? path(current + 1) : "./", more ? "Next →" : "Finish", "next-stop"),
    link(stops[current][0],"Exit"));
  bar.append(line);
  document.querySelector(".appbar").after(bar);
  document.body.dataset.guide = short ? "short" : "full";
  const panel = target.hash ? document.getElementById(target.hash.slice(1)) :
    document.querySelector("#demo, .proof section");
  panel?.classList.add("tour-panel");
  const start = document.querySelector(".tour-start");
  if (start) start.hidden = true;
  // While presenting, evidence links open independently without losing the current stop.
  document.querySelectorAll("main a[href^='https://']").forEach(link => {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  });
  document.querySelectorAll("main a[href^='#']").forEach(link => {
    link.href = location.pathname + link.hash;
  });
  if (current === 0) {
    document.querySelector("#demo")?.setAttribute("aria-label","Recorded testnet loan");
  }
  scrollTo(0,0);
});
