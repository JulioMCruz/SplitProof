// An optional signer: Varial, the browser wallet that used to be called Freighter. Testnet only.

import { Keypair, Networks, StrKey, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  disconnect,
  getNetworkDetails,
  isConnected,
  requestAccess,
  signTransaction,
} from "@stellar/varial-sdk";
import { StageError, type Visitor } from "./stage.ts";

const DECLINED = -4;
/** How long to wait for an answer from Varial itself, and from the person using it. */
const QUICK = 5_000;
const PERSON = 120_000;

/** Ask Varial for an account. It only shares the public address. */
export async function connectWallet(): Promise<Visitor> {
  if (!(await isConnected()).isConnected) {
    throw new StageError(
      "To sign with your own account, install Varial from varialwallet.com. The demo also runs without it.",
    );
  }
  const { address, error } = await within(PERSON, requestAccess());
  if (error || !StrKey.isValidEd25519PublicKey(address)) {
    throw new StageError("Varial did not share an account. The demo also runs without it.");
  }
  await onTestnet();
  return { address, sign: (tx) => sign(tx, address) };
}

/** Ask Varial for an address only. Nothing is signed, so any network will do. */
export async function walletAddress(): Promise<string> {
  if (!(await isConnected()).isConnected) {
    throw new StageError("Install Varial from varialwallet.com to use your wallet, or paste an address.");
  }
  const { address, error } = await within(PERSON, requestAccess());
  if (error || !StrKey.isValidEd25519PublicKey(address)) {
    throw new StageError("Varial did not share an address. You can paste one instead.");
  }
  return address;
}

/** Ask Varial to forget this page. */
export async function disconnectWallet() {
  const { error } = await disconnect();
  if (error) {
    throw new StageError("Disconnected here. To finish, remove this site in Varial's settings.");
  }
}

/** Varial can stay silent, for example when its window is closed. A late answer is ignored. */
async function within<T>(limit: number, answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silence = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new StageError("Varial did not answer, so nothing was sent. Try again.")),
      limit,
    );
  });
  return Promise.race([answer, silence]).finally(() => clearTimeout(timer));
}

async function onTestnet() {
  const { networkPassphrase } = await within(
    QUICK,
    getNetworkDetails().catch(() => ({ networkPassphrase: "" })),
  );
  if (networkPassphrase !== Networks.TESTNET) {
    throw new StageError("Switch Varial to Testnet and try again. This demo uses no real money.");
  }
}

/** Get `tx` signed, and send nothing unless it comes back unchanged and signed by `address`. */
async function sign(tx: Transaction, address: string): Promise<Transaction> {
  await onTestnet();
  const { signedTxXdr, error } = await within(
    PERSON,
    signTransaction(tx.toXDR(), { networkPassphrase: Networks.TESTNET, address }),
  );
  if (error) {
    throw new StageError(
      error.code === DECLINED
        ? "You declined it in Varial, so nothing was sent."
        : "Varial could not sign it, so nothing was sent. Is it unlocked?",
    );
  }
  const signed = read(signedTxXdr);
  const hash = tx.hash();
  if (!(signed instanceof Transaction) || !same(signed.hash(), hash)) {
    throw new StageError("Varial returned a different transaction, so nothing was sent.");
  }
  const key = Keypair.fromPublicKey(address);
  if (!signed.signatures.some((one) => key.verify(hash, one.signature))) {
    throw new StageError(`Switch Varial back to ${short(address)}, the account that started.`);
  }
  return signed;
}

function read(envelope: string) {
  try {
    return TransactionBuilder.fromXDR(envelope, Networks.TESTNET);
  } catch {
    return null;
  }
}

const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, index) => byte === b[index]);

export const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
