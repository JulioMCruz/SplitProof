// From a checkout: node verify.mjs [--mandate | --joint-depth | --funded | --workout] [--offline]. Never reads wallet files or .env.
import { mkdtempSync, cpSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
const args = process.argv.slice(2);
if (args.filter(x=>x!=="--offline").length>1 || Number(process.versions.node.split(".")[0]) < 24 || args.some((x) => x !== "--offline" && x !== "--mandate" && x !== "--joint-depth" && x !== "--funded" && x !== "--workout"))
  throw Error("Use Node 24+ and node verify.mjs [--mandate | --joint-depth | --funded | --workout] [--offline]");
const source = fileURLToPath(new URL("./", import.meta.url));
let tmp;
try {
  let base = source;
  if (!existsSync(join(source, "web/node_modules/@stellar/stellar-sdk/package.json"))) {
    // Bootstrap in isolation. Do not mutate an integrator's existing installation.
    base = tmp = mkdtempSync(join(tmpdir(), "splitproof-verify-"));
    for (const item of [
      "web/package.json",
      "web/package-lock.json",
      "web/src",
      "web/verify-all.mjs",
      "web/public/wasm",
      ...(args.includes("--workout") ? ["web/public/workout.json","web/public/blend-curve.csv"] : []),
      ...(args.includes("--funded") ? ["web/public/funded-depth.json"] : []),
      ...(args.includes("--mandate") ? ["web/public/mandate.json","web/public/permissions.json","web/public/pools"] : []),
      "web/public/advisory-example.json",
      "web/public/parity.csv",
      ...(args.includes("--joint-depth") ? ["web/public/joint-depth.json","web/public/joint-grid.csv","web/public/direct-source.json","integrations/credit-desk/source.mjs"] : []),
      "web/public/credit-desk.json",
      "web/public/ticket.json",
      "web/public/underwrite.json",
      "web/public/commitments.json",
      "web/public/pool-joint.json",
      "sdk/src",
      "sdk/package.json",
      "deployments/testnet.json",
      "contracts/committed/tests/fixtures/book.bin",
    ]) {
      cpSync(join(source, item), join(base, item), { recursive: true });
    }
    console.log("Preparing locked dependencies in a temporary directory…");
    execFileSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["ci", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund", ...args.filter(x=>x==="--offline")],
      { cwd: join(base, "web"), stdio: "inherit", shell: process.platform === "win32" },
    );
  }
  const { verify, verifyOperator, verifyB, verifyFunded, verifyWorkout } = await import(pathToFileURL(join(base, "web/verify-all.mjs")).href);
  await (args.includes("--workout") ? verifyWorkout : args.includes("--funded") ? verifyFunded : args.includes("--joint-depth") ? verifyB : args.includes("--mandate") ? verifyOperator : verify)(args.includes("--offline"));
} catch (error) {
  console.error("Verification incomplete.", error.message);
  process.exitCode = 1;
} finally {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
}
