// What Vercel runs every hour, as `vercel.json` says: it brings the share counts and the prices of the
// real stocks to testnet, and takes them through their splits. `npm run report`, `prices` and `keep` do
// the same by hand. It fails when a stock needs its guardian, and the log says which one.

import { createHash, timingSafeEqual } from "node:crypto";
import { xdr } from "@stellar/stellar-sdk";
import { read } from "./stage.ts";
import { LIVE } from "./stocks.ts";
import { bringPrices } from "./buyer.ts";
import { lookAfter } from "./keeper.ts";
import recovery from "./recovery-run.json" with {type:"json"};
import { retryScheduled } from "./recover.ts";
import { report } from "./reporter.ts";

/** Vercel sends CRON_SECRET with every run. Without one, nobody can start this. */
function isVercel(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const digest = (text: string) => createHash("sha256").update(text).digest();
  const sent = request.headers.get("authorization") ?? "";
  return timingSafeEqual(digest(sent), digest(`Bearer ${secret}`));
}

// The price-only route must not refresh checked_at: that would hide a failed reporter.
export async function priceTick(request: Request): Promise<Response> {
  if (!isVercel(request)) return new Response("Only the schedule starts this.\n", { status: 401 });
  try {
    const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol("QQQ")]);
    const latest = async () => Number((await read(LIVE.feed, "lastprice", [asset]))?.timestamp ?? 0);
    const previous = await latest();
    const rows = await bringPrices(console.log);
    const signed = rows.find(row => row.symbol === "QQQ")?.signed;
    const current = await latest();
    if (!signed || !(current > previous && current >= signed.timestamp)) {
      console.error("QQQ did not advance during this price cycle.");
      return new Response("No new QQQ price.\n", { status: 503 });
    }
    return new Response("Price cycle complete.\n");
  } catch {
    return new Response("Price cycle failed.\n", { status: 500 });
  }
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

// Run independently of the primary reporter. A missed slot is never cleared
// just because a price was available.
export async function recoveryTick(request:Request):Promise<Response>{
  if(!isVercel(request)) return new Response("Only the schedule starts this.\n",{status:401});
  try {
    const batches=await retryScheduled(recovery.guard);
    const incomplete=batches.some(row=>row.state==="hold"||row.state==="partial");
    console.log("Report recovery",JSON.stringify(batches));
    return Response.json({batches},{status:incomplete?503:200});
  } catch {
    return new Response("Recovery unavailable. Keep the existing deadline.\n",{status:503});
  }
}
