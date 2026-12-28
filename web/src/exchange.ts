// Buys what a throwaway account needs on Stellar's own exchange, with its test XLM.

import {
  Asset,
  Networks,
  Operation,
  type Transaction,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { patiently, server, type Visitor } from "./stage.ts";

/** Circle's test dollar. */
export const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");

/** What to buy, how much of it, and the most to pay in XLM. Without an amount, only get ready to hold it. */
type Order = { asset: Asset; amount?: string; most?: string };

export async function buyOnStellar({ address, sign }: Visitor, orders: Order[]): Promise<string> {
  const builder = new TransactionBuilder(await patiently(() => server.getAccount(address)), {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  });
  for (const { asset, amount, most } of orders) {
    builder.addOperation(Operation.changeTrust({ asset }));
    if (!amount || !most) continue;
    builder.addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: most,
        destination: address,
        destAsset: asset,
        destAmount: amount,
        path: [],
      }),
    );
  }
  const signed = (await sign(builder.setTimeout(60).build())) as Transaction;
  // The same signed transaction only counts once, however often it is sent.
  const { hash } = await patiently(async () => {
    const sent = await server.sendTransaction(signed);
    if (sent.status === "TRY_AGAIN_LATER") throw new Error("Stellar testnet is busy.");
    return sent;
  });
  const { status } = await server.pollTransaction(hash, { attempts: 30 });
  if (status !== "SUCCESS") throw new Error("Stellar's exchange did not take the order. Try again.");
  return hash;
}
