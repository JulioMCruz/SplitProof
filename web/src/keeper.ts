// Takes a listed stock through a split without its guardian: record the price of a share before it, and
// reopen after it. The contract checks both, so anyone can do this from any account.

import { Address, xdr } from "@stellar/stellar-sdk";
import { type Sent, STATUS, type Status, type Visitor, patiently, read, send } from "./stage.ts";

/** What there is to do for one stock now. `call` means that only its guardian can go on. */
export type Duty = "nothing" | "mark" | "wait" | "reopen" | "call";

export function duty(status: Status, announced: boolean): Duty {
  switch (status) {
    case "open":
      return announced ? "mark" : "nothing";
    case "ready":
      return "reopen";
    case "closing":
    case "waiting":
    // The feed has nothing recent, for example while its market is too thin.
    case "no-price":
    // Right after a split, some feeds go back to the old price for a while.
    case "old-price":
      return "wait";
    // Before the date, both pass by themselves.
    case "new-price":
    case "ambiguous":
      return announced ? "wait" : "call";
    default:
      return "call";
  }
}

export type Done = { token: string; status: Status; duty: Duty; sent?: Sent<unknown> };

/** Look at every token, and do what is due. */
export async function keep(
  visitor: Visitor,
  oracle: string,
  registry: string,
  tokens: string[],
): Promise<Done[]> {
  const args = tokens.map((token) => new Address(token).toScVal());
  const infos: { next_action_id: number }[] = await patiently(() =>
    read(registry, "share_infos", [xdr.ScVal.scvVec(args)]),
  );
  const done: Done[] = [];
  for (const [index, token] of tokens.entries()) {
    const arg = [args[index]!];
    const status = STATUS[await patiently(() => read(oracle, "status", arg))]!;
    const due = duty(status, infos[index]!.next_action_id !== 0);
    const acts = due === "mark" || due === "reopen";
    const sent = acts && (await patiently(() => send(visitor, oracle, due, arg, false)));
    done.push({ token, status, duty: due, ...(sent && { sent }) });
  }
  return done;
}
