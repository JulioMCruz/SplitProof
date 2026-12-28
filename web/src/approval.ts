// What the issuer of a fund signs to let a vault hold it: `npm run approval`. It reads Stellar's main
// network, and never asks for a key, signs or sends anything.
//
//   npm run approval                            BENJI, and the vault of the last run on testnet
//   npm run approval -- <vault> <CODE:ISSUER>   any vault, and any fund with the same switches

import { recorded } from "./fund-record.ts";
import { BENJI, Problem, approval, asked, lab, type Prepared } from "./issuer.ts";

const EXAMPLE = recorded().contracts!.vault;

function line(name: string, value: string) {
  console.log(`  ${name.padEnd(16)}${value}`);
}

function show(title: string, { xdr, fee, until }: Prepared, weight: number) {
  console.log(`\n${title}, unsigned:\n\n${xdr}\n`);
  console.log(`Read what it says in Stellar Lab, which may ask first to confirm the network:\n\n${lab(xdr)}\n`);
  line("Fee", `at most ${fee.toFixed(4)} XLM`);
  line("Signatures", `keys of that account with a weight of ${weight} together`);
  line("Valid until", `${new Date(until).toISOString().slice(0, 16)} UTC, or until that account sends something else`);
}

try {
  const { vault, asset } = asked(process.argv.slice(2), { vault: EXAMPLE, asset: BENJI });
  const found = await approval({ vault, asset });
  const { approve, undo, weight } = found;
  const code = asset.split(":")[0]!;

  console.log(`May this vault hold ${code}? Read from Stellar's main network at ledger ${found.ledger}.\n`);
  line("The fund", found.name);
  line("Its contract", found.contract);
  line("Who approves", `${found.admin}${asset.endsWith(found.admin) ? ", its issuer" : ""}`);
  line("The vault", vault);
  if (vault === EXAMPLE) line("", "It lives on Stellar's testnet. Here its address is only an example.");
  else if (!found.exists) line("", "There is no contract at this address on the main network yet.");
  line("Approved today", found.approved ? "yes, so there is nothing to approve" : "no");

  if (approve) {
    const { after } = approve;
    line("To approve it", `set_authorized(vault, true), on the fund's contract`);
    line("Simulated", "it works, and it changes one thing: the vault may hold the fund");
    line("", `No share moves. The vault has ${after.shares} after it.`);
    if (after.canBeTakenBack) line("", "The issuer can take shares back from it, as from any other holder.");
  }
  line("The way back", "set_authorized(vault, false), from the same account");
  if (!undo) line("Simulated", "the network refuses it for this fund");
  else if (approve) line("Simulated", "it works too, from how things are today. After it, the vault may not hold the fund");
  else line("Simulated", `it works: the vault keeps its ${undo.after.shares} shares, and none can come in or out`);

  if (approve) show("The transaction that approves it", approve, weight);
  else if (undo) show("The transaction that takes the approval back", undo, weight);
  if (approve || undo) console.log("\nThis was a simulation. Only the signature of whoever approves makes it real.");
  if (approve && !found.exists) console.log("Sign it once the vault is on the main network, with its address there.");
} catch (error) {
  if (!(error instanceof Problem)) throw error;
  console.log(error.message);
  process.exitCode = 1;
}
