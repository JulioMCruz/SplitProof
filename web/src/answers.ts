// What both pools answered in the two recorded splits and in the recorded crash. Stellar's history keeps a hash of
// what each call returned, so an answer saved here can be compared with it at any time.
//
// `node src/answers.ts` saves them, up to a week after a recording. Later, testnet has only the hashes.

import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { scValToNative, xdr } from "@stellar/stellar-sdk";
import splits from "./recorded.json" with { type: "json" };
import type { Frame } from "./run.ts";
import { answer, patiently, server, type Outcome } from "./stage.ts";

/** The steps that ask both pools for something. */
export const asked = (["count-first", "price-first", "crash"] as const).flatMap((story) =>
  (splits.runs[story].frames as Frame[]).flatMap(({ step, hash, outcome }) => (outcome ? [{ story, step, hash, outcome }] : [])),
);

/** What the call of a transaction returned, with its events, as Stellar hashes them. */
async function answered(hash: string): Promise<string> {
  const found = await patiently(() => server.getTransaction(hash));
  if (found.status !== "SUCCESS" || !found.returnValue) throw new Error(`Testnet does not have ${hash} any more.`);
  const events = found.events.contractEventsXdr.flat();
  return new xdr.InvokeHostFunctionSuccessPreImage({ returnValue: found.returnValue, events }).toXDR("base64");
}

/** What a saved answer says about each pool, and whether it is the one behind `result`, from Stellar's history. */
export function decided(saved: string, result: string): { kept: boolean; outcome: Outcome } {
  const { returnValue } = xdr.InvokeHostFunctionSuccessPreImage.fromXDR(saved, "base64");
  const { careful, guarded } = scValToNative(returnValue) as Record<keyof Outcome, number>;
  const hash = createHash("sha256").update(Buffer.from(saved, "base64")).digest("hex");
  const kept = JSON.stringify(xdr.TransactionResult.fromXDR(result, "base64")).includes(`"success":"${hash}"`);
  return { kept, outcome: { careful: answer(careful), guarded: answer(guarded) } };
}

if (process.argv[1]?.endsWith("answers.ts")) {
  const saved = Object.fromEntries(await Promise.all(asked.map(async ({ hash }) => [hash, await answered(hash)])));
  await writeFile(new URL("./answers.json", import.meta.url), `${JSON.stringify(saved, null, 2)}\n`);
}
