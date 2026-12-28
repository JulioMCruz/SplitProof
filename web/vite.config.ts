import { defineConfig } from "vite";
import vercel from "../vercel.json" with { type: "json" };

// `npm run preview` answers with the same protections as the published page.
const headers = Object.fromEntries(vercel.headers[0]!.headers.map(({ key, value }) => [key, value]));

export default defineConfig({
  base: "./",
  server: { fs: { allow: [".."] } },
  preview: { headers },
  // Everything is a file of our own: the page only accepts those.
  build: {
    target: "es2023",
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    // The home page, about a fund's dividends, and the page about stock splits.
    rolldownOptions: { input: ["index.html", "splits.html"] },
  },
});
