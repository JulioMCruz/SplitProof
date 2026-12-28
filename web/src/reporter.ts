// Copies the share counts of the real stocks from Robinhood Chain to the registry on testnet.

import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { EXPLORER, patiently, send, type Visitor } from "./stage.ts";
import { REGISTRY, STAND_IN, STOCKS, fromRobinhoodChain } from "./stocks.ts";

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
  const reports = [...STOCKS, STAND_IN].map(({ symbol, stellar, origin }) => {
    const { now, next, effectiveAt } = counts[STOCKS.findIndex((stock) => stock.symbol === symbol)]!;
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
  const { hash } = await patiently(() => send(reporter, REGISTRY, "report", args));
  say(`Reported ${STOCKS.length} share counts: ${EXPLORER}/tx/${hash}`);
}
