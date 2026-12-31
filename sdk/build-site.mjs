// Package exactly the compiled modules and examples that are copied to the site.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pkg from "./package.json" with { type: "json" };

const root = fileURLToPath(new URL("./", import.meta.url));
const out = fileURLToPath(new URL("../web/dist/sdk/v" + pkg.version + "/", import.meta.url));
mkdirSync(out, { recursive: true });
cpSync(root + "dist", out, { recursive: true });
cpSync(root + "examples", out + "examples", { recursive: true });
const filename = "splitproof-sdk-" + pkg.version + ".tgz";
execFileSync("npm", [
  "pack", "--ignore-scripts", "--pack-destination", out, "--silent", "--offline"
], { cwd: root, encoding: "utf8" });
const sha = createHash("sha256").update(readFileSync(out + filename)).digest("hex");
writeFileSync(out + "SHA256SUMS", sha + "  " + filename + "\n");
console.log("SDK", filename, sha);
