import { defineConfig } from "vite";

// A self-hosted ES module with its own shadow styles. No CDN or third-party scripts.
export default defineConfig({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    target:"es2023", outDir:"dist/widget",
    lib: { entry:"src/pool-widget.ts", formats:["es"], fileName:() => "splitproof.js" },
    rolldownOptions: { output: { codeSplitting:false } }
  }
});
