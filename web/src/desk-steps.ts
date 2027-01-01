// Shared XDR checks for the funded order and its two recovery arms.
import {
  Address,
  hash,
  Keypair,
  Networks,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { check, type Step } from "./late-check.ts";
import { payment } from "./committed-proof.ts";
import { checksum } from "./permissions.ts";
import deployment from "../../deployments/testnet.json" with { type: "json" };
const bookHash = "9b5551ee723972fd81fce3bd39ea65012e726ee8d38577eac0e62462563027b0";
const hex = (v: Uint8Array) => Array.from(v, (b) => b.toString(16).padStart(2, "0")).join("");
export type People = Record<"lender" | "maker" | "first" | "second", string>;
export type Desk = {
  pool: string;
  stock: string;
  usd: string;
  feed: string;
  people: People;
  pricing: string;
};

export type SignedStep = Step & { envelope: string };
export function deskSteps(steps: SignedStep[], people: People, pricing: string, wasm: string) {
  const { lender } = people;
  let index = 0;
  const sources: string[] = [];
  function next(label: string, source: string) {
    const i = index++,
      s = steps[i];
    sources.push(source);
    check(
      s.label === label && (!i || (steps[i - 1].ledger < s.ledger && steps[i - 1].time < s.time)),
      label,
    );
    const tx = TransactionBuilder.fromXDR(s.envelope, Networks.TESTNET);
    check(
      "source" in tx &&
        tx.source === source &&
        hex(tx.hash()) === s.hash &&
        tx.signatures.length === 1 &&
        Keypair.fromPublicKey(source).verify(tx.hash(), tx.signatures[0].signature),
      label + " signature",
    );
    const op = tx.operations[0];
    if (tx.operations.length !== 1 || op.type !== "invokeHostFunction" || op.source)
      throw Error(label + " operation");
    const pre = xdr.InvokeHostFunctionSuccessPreImage.fromXDR(s.preimage, "base64");
    return { auth: op.auth ?? [], s, f: op.func, v: scValToNative(pre.returnValue), events: pre.events };
  }
  function invoke(
    contract: string,
    label: string,
    source: string,
    name: string,
    ...args: (string | bigint | boolean | number)[]
  ) {
    const r = next(label, source);
    if (r.f.type !== "hostFunctionTypeInvokeContract") throw Error(label + " method");
    const c = r.f.invokeContract;
    check(
      Address.fromScAddress(c.contractAddress).toString() === contract &&
        c.functionName.toString() === name &&
        args.length === c.args.length &&
        args.every((a, j) =>
          a === "book" ? hex(hash(c.args[j].toXDR())) === bookHash : scValToNative(c.args[j]) === a,
        ),
      label + " inputs",
    );
    return r;
  }

  function uploadWasm() {
    const upload = next("upload", lender);
    check(
      upload.f.type === "hostFunctionTypeUploadContractWasm" &&
        hex(hash(upload.f.wasm)) === wasm &&
        hex(upload.v) === wasm,
      "WASM",
    );
  }
  function deploy(contract: string, desk: Desk, prefix = "") {
    const { usd, pool } = desk;
    const call = (
      label: string,
      source: string,
      name: string,
      ...args: (string | bigint | boolean | number)[]
    ) => invoke(contract, prefix + label, source, name, ...args);
    const { f, v } = next(prefix + "create", lender);
    if (f.type !== "hostFunctionTypeCreateContractV2") throw Error("funded deployment");
    const { constructorArgs, executable } = f.createContractV2;
    const [actors, quote, token, blend, feed, stop] = constructorArgs.map((a) => scValToNative(a));
    check(
      v === contract &&
        executable.type === "contractExecutableWasm" &&
        hex(executable.wasmHash.value) === wasm &&
        constructorArgs.length === 6 &&
        checksum(actors) === checksum(people) &&
        quote === pricing &&
        hex(token) === deployment.wasm.share_token &&
        hex(blend) === deployment.wasm.blend_pool_v2 &&
        hex(feed) === deployment.wasm.demo_feed &&
        stop === deployment.backstop,
      "funded dependencies",
    );
    const seed = call("seed", lender, "seed");
    check(
      checksum(seed.v) === checksum(desk) &&
        checksum(desk.people) === checksum(people) &&
        desk.pricing === pricing,
      "pool",
    );
    payment(seed.s, usd, lender, pool, 2000000000n);

    return call;
  }
  return { uploadWasm, deploy, sources };
}
