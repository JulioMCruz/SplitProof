// Buys what a throwaway account needs on Stellar's own exchange, with its test XLM.

import {
  Asset,
  Horizon,
  Networks,
  Operation,
  type Transaction,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import type { Visitor } from "./stage.ts";

const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
/** Circle's test dollar. */
export const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");

/** What to buy, how much of it, and the most to pay in XLM. */
type Order = { asset: Asset; amount: string; most: string };

export async function buyOnStellar({ address, sign }: Visitor, orders: Order[]) {
  const builder = new TransactionBuilder(await horizon.loadAccount(address), {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  });
  for (const { asset, amount, most } of orders) {
    builder.addOperation(Operation.changeTrust({ asset }));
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
  await horizon.submitTransaction(signed);
}
