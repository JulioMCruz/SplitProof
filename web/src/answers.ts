// Saves what both pools answered in the two recorded splits and in the recorded crash, for `decisions.ts`.
//
// `node src/answers.ts` works up to a week after a recording. Later, testnet has only the hashes.

import { writeFile } from "node:fs/promises";
import { xdr } from "@stellar/stellar-sdk";
import { asked } from "./decisions.ts";
import { patiently, server } from "./stage.ts";

/** What the call of a transaction returned, with its events, as Stellar hashes them. */
async function answered(hash: string): Promise<string> {
  const found = await patiently(() => server.getTransaction(hash));
  if (found.status !== "SUCCESS" || !found.returnValue) throw new Error(`Testnet does not have ${hash} any more.`);
  const events = found.events.contractEventsXdr.flat();
  return new xdr.InvokeHostFunctionSuccessPreImage({ returnValue: found.returnValue, events }).toXDR("base64");
}

const saved = Object.fromEntries(await Promise.all(asked.map(async ({ hash }) => [hash, await answered(hash)])));
await writeFile(new URL("./answers.json", import.meta.url), `${JSON.stringify(saved, null, 2)}\n`);
