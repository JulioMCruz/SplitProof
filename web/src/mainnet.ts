// What Stellar's main network says about the real tokens right now: who may hold them, and what code
// Blend's own pool runs there. The page and `npm run stocks` ask it. It reads, and signs nothing.

import { Account, Address, Asset, Contract, Networks, TransactionBuilder, rpc, scValToNative } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import type { Mainnet } from "./home-words.ts";
import { READER, codeOf, patiently } from "./stage.ts";
import { STOCKS, inContracts } from "./stocks.ts";

/** Two public servers. The second one answers when the first one does not. */
const SERVERS = ["https://mainnet.sorobanrpc.com", "https://soroban-rpc.mainnet.stellar.gateway.fm"];
/** "Fixed v2.1", a pool that Blend lists: https://docs.blend.capital/mainnet-deployments */
export const BLEND_POOL = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO";
const SANDISK = STOCKS.find(({ symbol }) => symbol === "SNDK")!.stellar;
/** Franklin Templeton's fund. Its issuer approves each holder. */
const BENJI = new Asset("BENJI", "GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5").contractId(Networks.PUBLIC);

/** Whether a token's own contract lets another contract hold it, and at which ledger. */
async function mayHold(server: rpc.Server, token: string, holder: string): Promise<{ may: boolean; ledger: number }> {
  const call = new Contract(token).call("authorized", new Address(holder).toScVal());
  const tx = new TransactionBuilder(new Account(READER, "0"), { fee: "100", networkPassphrase: Networks.PUBLIC })
    .addOperation(call)
    .setTimeout(30)
    .build();
  const answer = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(answer) || !answer.result) throw new Error("Stellar's main network did not answer.");
  return { may: scValToNative(answer.result.retval), ledger: answer.latestLedger };
}

async function ask(url: string): Promise<Omit<Mainnet, "open" | "held" | "balances">> {
  const server = new rpc.Server(url, { timeout: 10_000 });
  const [stock, fund, code] = await Promise.all([
    mayHold(server, SANDISK, BLEND_POOL),
    mayHold(server, BENJI, BLEND_POOL),
    codeOf(BLEND_POOL, server),
  ]);
  return { stock: stock.may, fund: fund.may, sameCode: code === deployment.wasm.blend_pool_v2, ledger: stock.ledger };
}

export async function mainnet(): Promise<Mainnet & { closed: string[] }> {
  const [tokens, rest] = await Promise.all([
    patiently(inContracts),
    ask(SERVERS[0]!).catch(() => patiently(() => ask(SERVERS[1]!))),
  ]);
  return { ...tokens, ...rest };
}
