// Copies the share counts of the real stocks from Robinhood Chain to the registry on testnet.

import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { EXPLORER, patiently, send, type Visitor } from "./stage.ts";
import { REGISTRY, STAND_IN, STOCKS, fromRobinhoodChain, type Count, type Stock } from "./stocks.ts";

/** `secret` has to belong to one of the reporters of the registry. */
export async function report(secret: string | undefined, say: (line: string) => void) {
  if (!secret) throw new Error("REPORTER_SECRET is missing.");
  const key = Keypair.fromSecret(secret);
  const reporter: Visitor = {
    address: key.publicKey(),
    sign: (tx) => {
      tx.sign(key);
      return tx;
    },
  };

  const counts = await fromRobinhoodChain();
  const batch = [...STOCKS, STAND_IN];
  const {hash}=await publishCounts(reporter, REGISTRY, batch, batch.map(({ symbol }) =>
    counts[STOCKS.findIndex((stock) => stock.symbol === symbol)]!));
  say(`Reported ${STOCKS.length} share counts: ${EXPLORER}/tx/${hash}`);
}

export async function publishCounts(reporter: Visitor, registry:string, stocks: Stock[], counts: Count[]) {
  const reports = stocks.map(({ stellar, origin }, index) => {
    const { now, next, effectiveAt } = counts[index];
    const count = nativeToScVal(
      {
        after: next,
        before: now,
        effective_at: BigInt(effectiveAt),
        origin: `eip155:4663/erc20:${origin}`,
      },
      {
        type: {
          after: ["symbol", "i128"],
          before: ["symbol", "i128"],
          effective_at: ["symbol", "u64"],
          origin: ["symbol", "string"],
        },
      },
    );
    return nativeToScVal(
      { count, token: new Address(stellar) },
      { type: { count: ["symbol", null], token: ["symbol", null] } },
    );
  });

  const args = [new Address(reporter.address).toScVal(), xdr.ScVal.scvVec(reports)];
  return patiently(() => send(reporter, registry, "report", args));
}
