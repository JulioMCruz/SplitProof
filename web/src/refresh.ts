// What Vercel runs every hour, as `vercel.json` says: it brings the share counts and the prices of the
// real stocks to testnet, and takes them through their splits. `npm run report`, `prices` and `keep` do
// the same by hand. It fails when a stock needs its guardian, and the log says which one.

import { createHash, timingSafeEqual } from "node:crypto";
import { bringPrices } from "./buyer.ts";
import { lookAfter } from "./keeper.ts";
import { report } from "./reporter.ts";

/** Vercel sends CRON_SECRET with every run. Without one, nobody can start this. */
function isVercel(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const digest = (text: string) => createHash("sha256").update(text).digest();
  const sent = request.headers.get("authorization") ?? "";
  return timingSafeEqual(digest(sent), digest(`Bearer ${secret}`));
}

export async function GET(request: Request): Promise<Response> {
  if (!isVercel(request)) return new Response("Only the schedule starts this.\n", { status: 401 });
  const steps: [string, () => Promise<unknown>][] = [
    ["share counts", () => report(process.env.REPORTER_SECRET, console.log)],
    ["prices", () => bringPrices(console.log)],
    // Even when there was nothing to buy: a split does not wait for that.
    [
      "splits",
      async () => {
        const waiting = await lookAfter(console.log);
        if (waiting > 0) throw new Error(`${waiting} of the stocks need their guardian.`);
      },
    ],
  ];
  const failed: string[] = [];
  for (const [name, run] of steps) {
    try {
      await run();
    } catch (error) {
      failed.push(name);
      console.error(`${name}: ${error instanceof Error ? error.message : error}`);
    }
  }
  const answer = failed.length > 0 ? `Failed: ${failed.join(", ")}.\n` : "Done.\n";
  return new Response(answer, { status: failed.length > 0 ? 500 : 200 });
}
