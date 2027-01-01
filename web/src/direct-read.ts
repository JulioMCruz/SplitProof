import { Account, Address, Asset, Contract, Networks, TransactionBuilder, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { checkDirect } from "../../integrations/credit-desk/source.mjs";
import type { ProposalFile } from "../../sdk/src/proposal.ts";

export function directRead(file:ProposalFile) {
  return checkDirect({Account, Address, Asset, Contract, Networks, TransactionBuilder, rpc, scValToNative, xdr},file);
}
