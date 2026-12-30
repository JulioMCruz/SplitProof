import { Address, hash, Networks, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { patiently } from "./stage.ts";

export type Step = { label: string; hash: string; ledger: number; time: number; preimage: string };
export type Recording = { network: string; account: string; digest: string; steps: Step[] };
const order = ["upload","stock","stage","admin","open","baseline","late_price","exposed",
  "still_late","late_report","paused","late_review","resumed","final"];
const methods = ["","","","set_admin","open","look","late_price","borrow",
  "look","late_report","borrow","late_review","borrow","look"];
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
const unpack = (step: Step) => scValToNative(xdr.InvokeHostFunctionSuccessPreImage.fromXDR(step.preimage, "base64").returnValue);
export function check(ok: boolean, label: string) {
  if (!ok) throw new Error("Unexpected receipt at " + label);
}

// Check the recorded story independently of the public history service.
export function decode(run: Recording, order: string[], extraUpload = false) {
  const { steps } = run;
  check(run.network === "testnet" && steps.length === order.length, "network / count");
  steps.forEach((s,i) => check(s.label === order[i] && /^[0-9a-f]{64}$/.test(s.hash) &&
    (i === 0 || (s.time > steps[i-1].time && s.ledger > steps[i-1].ledger)), s.label));
  check(new Set(steps.map(s => s.hash)).size === steps.length, "duplicate");
  const values = steps.map(unpack);
  check(hex(values[0]) === run.digest && values[extraUpload ? 5 : 4].stock === values[extraUpload ? 2 : 1], "setup");
  return values;
}

export function replay(run: Recording) {
  const values = decode(run, order);
  const { steps } = run;
  const scene = values[4];
  check(scene.guarded !== scene.careful, "pool pair");
  for (const [i, count, share, plain, guarded] of [
    [5,1,75516,75516,75516], [6,1,8991,8991,8991], [8,1,8991,8991,8991],
    [9,8,8991,71928,0], [11,8,8991,71928,71928], [13,8,8991,71928,71928]
  ]) {
    const v = values[i];
    check(Number(v.now) === steps[i].time && v.shares_per_token === BigInt(count) * 10n**18n &&
      v.share_price === BigInt(share)*100000n && v.careful.price === BigInt(plain)*100000n &&
      v.guarded.price === BigInt(guarded)*100000n &&
      ["careful","guarded","stock","registry","oracle","feed","usd"].every(k => v.scene[k] === scene[k]), steps[i].label);
  }
  check(values[9].oracle_status === 4 && values[11].oracle_status === 0, "guardian review");
  for (const side of ["careful", "guarded"]) {
    check(values[5][side].collateral === 100_000_000n && values[5][side].debt / 10_000_000n === 4000n &&
      values[13][side].debt / 10_000_000n === (side === "careful" ? 4200n : 4100n), "debt");
  }
  for (const [i,a,b] of [[7,1205,1205],[10,0,1],[12,0,0]]) {
    check(values[i].careful === a && values[i].guarded === b, steps[i].label);
  }
  return values;
}

export async function verifyLate(run: Recording, progress = (_n: number) => {}) {
  return verifySteps(run, replay(run), methods, 1000000000n, progress);
}

export async function verifySteps(run: Recording, values: ReturnType<typeof decode>, methods: string[],
  amount: bigint, progress: (n: number) => void, oracleDigest?: string) {
  const shift = oracleDigest ? 1 : 0;
  let done = 0;
  for (let start=0; start<run.steps.length; start+=3) {
    await Promise.all(run.steps.slice(start,start+3).map(async (s,offset) => {
      const i = start + offset;
      const r = await patiently(async () => {
        const response = await fetch("https://horizon-testnet.stellar.org/transactions/" + s.hash,
          { signal: AbortSignal.timeout(12000) });
        if (!response.ok) throw new Error("History unavailable");
        return response.json();
      });
      const tx = TransactionBuilder.fromXDR(r.envelope_xdr, Networks.TESTNET);
      check(r.successful && r.hash === s.hash && hex(tx.hash()) === s.hash &&
        r.source_account === run.account && r.ledger === s.ledger && Date.parse(r.created_at) === s.time*1000, s.label);
      const raw = Uint8Array.from(atob(s.preimage), ch => ch.charCodeAt(0));
      const digest = hex(hash(raw as Parameters<typeof hash>[0]));
      const result = xdr.TransactionResult.fromXDR(r.result_xdr, "base64");
      check(JSON.stringify(result).includes('"success":"' + digest + '"'), s.label);
      const op = tx.operations[0];
      if (tx.operations.length !== 1 || op.type !== "invokeHostFunction") throw new Error(s.label);
      if (i <= shift) check(op.func.type === "hostFunctionTypeUploadContractWasm", s.label);
      if (i === 1+shift) check(op.func.type === "hostFunctionTypeCreateContract", s.label);
      if (i === 2+shift) {
        if (op.func.type !== "hostFunctionTypeCreateContractV2") throw new Error(s.label);
        const { executable, constructorArgs } = op.func.createContractV2;
        const parts = scValToNative(constructorArgs[0]);
        const code = deployment.wasm;
        check(executable.type === "contractExecutableWasm" && hex(executable.wasmHash.value) === run.digest &&
          parts.sndk === values[1+shift] && hex(parts.oracle) === (oracleDigest ?? code.splitproof_oracle) &&
          hex(parts.pool) === code.blend_pool_v2 && hex(parts.registry) === code.share_registry &&
          hex(parts.feed) === code.demo_feed && hex(parts.multiply) === code.demo_multiply, s.label);
      }
      if (i >= 3+shift) {
        if (op.func.type !== "hostFunctionTypeInvokeContract") throw new Error(s.label);
        const call = op.func.invokeContract;
        check(Address.fromScAddress(call.contractAddress).toString() === (i===3+shift ? values[1+shift] : values[2+shift]) &&
          String(call.functionName) === methods[i] && scValToNative(call.args[0]) === (i===3+shift ? values[2+shift] : run.account), s.label);
        if (methods[i] === "open") check(scValToNative(call.args[1]) === (i === 4+shift ? 0 : 2), s.label);
        if (methods[i] === "borrow") check(scValToNative(call.args[1]) === amount, s.label);
      }
      progress(++done);
    }));
  }
  return done;
}
