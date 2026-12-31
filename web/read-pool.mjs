import { mkdir } from "node:fs/promises";
import { capturePool, examples, replayPool } from "./src/pool-reader.ts";
import { writeFile, readFile } from "node:fs/promises";
const args = process.argv.slice(2);
const list = args[0] === "--examples" ? examples.map((e) => e.id) : [args[0] ?? examples[0].id];
for (const id of list) {
  const fromFile = id.endsWith(".json");
  const data = fromFile
    ? JSON.parse(await readFile(id, "utf8"))
    : await capturePool(id, args.slice(1), console.error);
  if (data.scenario && !fromFile) throw Error("Unexpected live scenario");
  const r = replayPool(data, data.scenario?.shockBps, data.scenario?.requested);
  if (data.scenario && JSON.stringify(r.model) !== JSON.stringify(data.scenario))
    throw Error("Scenario mismatch");
  console.log(
    JSON.stringify(
      {
        name: r.name,
        family: r.family.name,
        ledger: r.ledger,
        accounts: data.accounts.length,
        eligible: r.rows.length,
        prices: r.prices,
        reason: r.reason,
        result: r.model,
      },
      null,
      2,
    ),
  );
  if (!fromFile) await mkdir("../target", { recursive: true });
  if (!fromFile) await writeFile("../target/screen-" + id + ".json", JSON.stringify(data, null, 2) + "\n");
}
