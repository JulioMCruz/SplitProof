// Light or dark. The page starts light, and remembers what the visitor chose. It runs before the page is
// painted, so nobody sees the other theme first.
{
  const root = document.documentElement;
  const KEY = "splitproof-theme";
  const show = (dark) => {
    root.dataset.theme = dark ? "dark" : "light";
    document.querySelector("meta[name=theme-color]").content = dark ? "#0f0f0f" : "#ffffff";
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
