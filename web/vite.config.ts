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
    // All pages use the same build and response headers.
    rolldownOptions: { input: ["index.html", "shares.html", "splits.html", "evidence.html", "operators.html", "history.html", "mainnet.html", "liquidity.html", "sdk.html", "auctions.html","incident.html","pools.html"] },
  },
});
