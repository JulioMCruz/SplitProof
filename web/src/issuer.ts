// The approval of a vault, ready for the issuer of a fund to check and sign. It builds the transaction
// and asks Stellar's main network what it would do. It never signs or sends anything, and there is no
// key to give it.
//
//   const found = await approval({ vault, asset: BENJI });
//   found.approved       may the vault hold the fund today?
//   found.approve        the transaction that approves it, or null when it may already
//   found.undo           the one that takes the approval back, or null when the network refuses it
//   found.approve.xdr    unsigned, to sign with whatever the issuer uses
//
// What comes back from the network is compared with what was asked. When it would touch anything else
// than this one approval, there is no transaction.

import { isDeepStrictEqual } from "node:util";
import {
  Account,
  Address,
  Asset,
  Contract,
  Networks,
  StrKey,
  type Transaction,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

export const BENJI = "BENJI:GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5";
/** Two public servers of the main network. The second one answers when the first one does not. */
const SERVERS = ["https://mainnet.sorobanrpc.com", "https://soroban-rpc.mainnet.stellar.gateway.fm"];
/** What to offer for a place in a ledger, in stroops: 0.01 XLM. Stellar charges only what is needed. */
const BID = 100_000;
/** Several people may have to sign, and not all of them today. */
const DAYS_TO_SIGN = 3;
const XLM = 10_000_000;

/** Something that is already explained in plain words. Anything else is the network. */
export class Problem extends Error {}
/** The network ran the call, and the fund's contract said no. */
class Refused extends Problem {}

export type Asked = { vault: string; asset: string };
export type Server = Pick<rpc.Server, "_getLedgerEntries" | "simulateTransaction">;

export type Prepared = {
  /** The transaction without a signature. */
  xdr: string;
  /** The most it can cost, in XLM. */
  fee: number;
  /** When it stops being valid, in milliseconds. */
  until: number;
  /** The one entry it writes: the vault's line in the fund's contract. */
  after: { shares: number; approved: boolean; canBeTakenBack: boolean };
};

export type Approval = {
  name: string;
  contract: string;
  /** Whoever may approve, and how much their signatures have to weigh together. */
  admin: string;
  weight: number;
  /** Is there a contract at the vault's address on the main network? */
  exists: boolean;
  approved: boolean;
  approve: Prepared | null;
  undo: Prepared | null;
  ledger: number;
};

/** A vault and an asset in any order. What is missing comes from `usual`. */
export function asked(words: string[], usual: Asked): Asked {
  const found = { ...usual };
  for (const word of words) {
    const [code = "", issuer = "", rest] = word.split(":");
    if (StrKey.isValidContract(word)) found.vault = word;
    else if (/^[a-zA-Z0-9]{1,12}$/.test(code) && StrKey.isValidEd25519PublicKey(issuer) && !rest) {
      found.asset = word;
    } else {
      throw new Problem(
        `"${word}" is not something to look up. Give the address of a vault, which starts with C, or a fund as CODE:ISSUER.`,
      );
    }
  }
  return found;
}

export async function approval(what: Asked, servers = SERVERS.map(open)): Promise<Approval> {
  for (const server of servers) {
    try {
      return await look(server, what);
    } catch (error) {
      if (error instanceof Problem) throw error;
    }
  }
  throw new Problem("Stellar's main network did not answer. Nothing is wrong with the fund: try again in a minute.");
}

/** Where Stellar Lab shows a transaction in words. It writes these addresses itself, with `/` before
    the signs that mean something to it:
    https://github.com/stellar/laboratory/blob/main/src/helpers/shareableUrl.ts */
export function lab(transaction: string): string {
  const fields = (values: Record<string, string>) =>
    Object.entries(values)
      .map(([key, value]) => `${key}=${encodeURI(value.replace(/[&;/]/g, "/$&"))}`)
      .join("&");
  const network = fields({
    id: "mainnet",
    label: "Mainnet",
    horizonUrl: "https://horizon.stellar.org",
    // The Lab has none of its own for this network.
    rpcUrl: "",
    passphrase: Networks.PUBLIC,
  });
  return `https://lab.stellar.org/xdr/view?$=network$${network};&xdr$${fields({ blob: transaction })};;`;
}

const open = (url: string): Server => new rpc.Server(url, { timeout: 20_000 });

async function look(server: Server, { vault, asset }: Asked): Promise<Approval> {
  const [code, issuer] = asset.split(":") as [string, string];
  const contract = new Asset(code, issuer).contractId(Networks.PUBLIC);
  const { found, ledger } = await entries(server, [instance(contract), instance(vault)]);
  if (!found[0]) {
    throw new Problem(
      `${code} has no contract on Stellar's main network yet, so no vault can hold it. ` +
        `Anybody can create it, once: stellar contract asset deploy --asset ${asset} --network mainnet`,
    );
  }
  const ask = async (method: string, ...args: xdr.ScVal[]) => {
    const call = new Contract(contract).call(method, ...args);
    const { result } = simulated(await server.simulateTransaction(built(new Account(issuer, "0"), call)));
    return scValToNative(result!.retval);
  };
  const name: string = await ask("name");
  const admin: string = await ask("admin");
  const approved: boolean = await ask("authorized", new Address(vault).toScVal());
  if (!StrKey.isValidEd25519PublicKey(admin)) {
    throw new Problem(
      `${approved ? "This vault may hold" : "This vault may not hold"} ${code} today. The contract ${admin} decides that, ` +
        "with rules of its own, so a change has to go through it.",
    );
  }

  const [account] = (await entries(server, [xdr.LedgerKey.fromJson({ account: { account_id: admin } })])).found;
  if (account?.type !== "account") throw new Error(`${admin} is not on the network.`);
  const { seqNum, thresholds } = account.account;
  const prepare = (approve: boolean) =>
    prepared(server, new Account(admin, seqNum.toString()), { contract, vault, approve });

  return {
    name,
    contract,
    admin,
    // Calling a contract needs the medium one of the three weights. Zero means that any signer will do.
    weight: Math.max(thresholds.value[2]!, 1),
    exists: Boolean(found[1]),
    approved,
    approve: approved ? null : await prepare(true),
    undo: await prepare(false).catch((error) => {
      if (error instanceof Refused) return null;
      throw error;
    }),
    ledger,
  };
}

type Call = { contract: string; vault: string; approve: boolean };

async function prepared(server: Server, admin: Account, call: Call): Promise<Prepared> {
  const { contract, vault, approve } = call;
  const args = [new Address(vault).toScVal(), xdr.ScVal.scvBool(approve)];
  const draft = built(admin, new Contract(contract).call("set_authorized", ...args));
  const answer = simulated(await server.simulateTransaction(draft));
  const after = onlyThis(answer, call);
  const tx = rpc.assembleTransaction(draft, answer).build();
  return { xdr: tx.toXDR(), fee: Number(tx.fee) / XLM, until: Number(tx.timeBounds!.maxTime) * 1_000, after };
}

const built = (source: Account, call: xdr.Operation): Transaction =>
  new TransactionBuilder(source, { fee: String(BID), networkPassphrase: Networks.PUBLIC })
    .addOperation(call)
    .setTimeout(DAYS_TO_SIGN * 24 * 60 * 60)
    .build();

function simulated(answer: rpc.Api.SimulateTransactionResponse) {
  if (rpc.Api.isSimulationError(answer)) {
    throw new Refused(`Stellar's main network refuses it: ${answer.error.split("\n")[0]}`);
  }
  if (rpc.Api.isSimulationRestore(answer)) {
    throw new Problem("Stellar has put a part of this away because nobody used it. It has to be restored first.");
  }
  return answer;
}

/**
 * What the transaction does, after checking that it does nothing else: the signature covers this one
 * call, the transaction may write this one entry, and the vault's shares are the same before and after.
 */
export function onlyThis(
  answer: rpc.Api.SimulateTransactionSuccessResponse,
  { contract, vault, approve }: Call,
): Prepared["after"] {
  const signed = {
    credentials: "source_account",
    root_invocation: {
      function: {
        contract_fn: {
          contract_address: contract,
          function_name: "set_authorized",
          args: [{ address: vault }, { bool: approve }],
        },
      },
      sub_invocations: [],
    },
  };
  const line = {
    contract_data: {
      contract,
      key: { vec: [{ symbol: "Balance" }, { address: vault }] },
      durability: "persistent",
    },
  };
  const { result, stateChanges = [], transactionData } = answer;
  const [change] = stateChanges;
  const [before, after] = [balance(change?.before), balance(change?.after)];
  const same =
    isDeepStrictEqual(result?.auth.map((one) => one.toJson()), [signed]) &&
    isDeepStrictEqual(transactionData.getReadWrite().map((key) => key.toJson()), [line]) &&
    isDeepStrictEqual(stateChanges.map(({ key }) => key.toJson()), [line]) &&
    after?.authorized === approve &&
    after.amount === (before?.amount ?? 0n);
  if (!same) {
    throw new Problem("The network's answer would do more than this one approval. There is nothing here to sign.");
  }
  return { shares: Number(after.amount) / XLM, approved: after.authorized, canBeTakenBack: after.clawback };
}

/** What an asset's contract keeps about a holder that is a contract too. */
function balance(entry?: xdr.LedgerEntry | null) {
  if (entry?.data.type !== "contractData") return null;
  return scValToNative(entry.data.contractData.val) as {
    amount: bigint;
    authorized: boolean;
    clawback: boolean;
  };
}

const instance = (contract: string) =>
  xdr.LedgerKey.fromJson({
    contract_data: { contract, key: "ledger_key_contract_instance", durability: "persistent" },
  });

/** Entries in the order of the keys, and the ledger they are from. */
async function entries(server: Server, keys: xdr.LedgerKey[]) {
  const { entries: some = [], latestLedger } = await server._getLedgerEntries(...keys);
  const found = keys.map((key) => {
    const entry = some.find((one) => one.key === key.toXDR("base64"));
    return entry && xdr.LedgerEntryData.fromXDR(entry.xdr, "base64");
  });
  return { found, ledger: latestLedger };
}
