import { mkdir } from "node:fs/promises";
import { verifyReport, matrix, toCsv, review } from "./src/account-review.ts";
import { capturePool, examples } from "./src/pool-reader.ts";
import { writeFile, readFile } from "node:fs/promises";
const args = process.argv.slice(2);
if (args[0] === "--study") {
  const saved = await Promise.all(
    ["screen-" + examples[0].id, "fixed-66293898"].map(async (id) =>
      JSON.parse(await readFile(new URL("./public/pools/" + id + ".json", import.meta.url), "utf8")),
    ),
  );
  process.stdout.write(toCsv(matrix(saved)));
  process.exitCode = 0;
} else {
  const list = args[0] === "--examples" ? examples.map((e) => e.id) : [args[0] ?? examples[0].id];
  for (const id of list) {
    const fromFile = id.endsWith(".json");
    const data = fromFile
      ? JSON.parse(await readFile(id, "utf8"))
      : await capturePool(id, args.slice(1), console.error);
    if (data.scenario && !fromFile) throw Error("Unexpected live scenario");
    const r = verifyReport(data);
    const borrower =
      fromFile && args[1]
        ? review(data, {
            account: args[1],
            requested: args[2],
            shockBps: Number(args[3] ?? 0),
            aprBps: Number(args[4] ?? 1000),
          })
        : data.review;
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
          result: borrower ? undefined : r.model,
          accountReview: borrower,
        },
        null,
        2,
      ),
    );
    if (!fromFile) await mkdir("../target", { recursive: true });
    if (!fromFile) await writeFile("../target/screen-" + id + ".json", JSON.stringify(data, null, 2) + "\n");
  }
}
