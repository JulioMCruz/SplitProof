import { Address, scValToNative, xdr } from "@stellar/stellar-sdk";
import { check, type Step } from "./late-check.ts";
import { confirmedCall, readEvents } from "./policy-receipts.ts";
import { codeOf } from "./stage.ts";
import deployment from "../../deployments/testnet.json" with { type: "json" };

export type Trial = { network: string; digest: string; borrower: string; steps: Step[] };
export const trialWasm = "1fe9b4131859188501f0fe8796534277bd4d0aa90cf303e2098ecc0199fc1fc1";
export const bid = 48969057n,
  quantity = 1376988n;
const labels = [
  "upload",
  "control-create",
  "control-lend",
  "protected-create",
  "protected-lend",
  "control-shock",
  "protected-shock",
  "protected-settle",
  "control-settle",
];
const hex = (raw: Uint8Array) => Array.from(raw, (v) => v.toString(16).padStart(2, "0")).join("");
const decode = (s: Step) =>
  scValToNative(xdr.InvokeHostFunctionSuccessPreImage.fromXDR(s.preimage, "base64").returnValue);
const scale = 1000000000000n;
const ceil = (n: bigint, d: bigint) => (n + d - 1n) / d;

export function replayTrial(run: Trial) {
  const { steps, borrower } = run;
  check(
    run.network === "testnet" && /^G[A-Z2-7]{55}$/.test(borrower) && run.digest === trialWasm,
    "testnet fixture",
  );
  check(
    steps.length === labels.length && new Set(steps.map((s) => s.hash)).size === steps.length,
    "unique steps",
  );
  steps.forEach((s, i) =>
    check(
      s.label === labels[i] &&
        /^[0-9a-f]{64}$/.test(s.hash) &&
        (!i || (s.ledger > steps[i - 1].ledger && s.time > steps[i - 1].time)),
      labels[i],
    ),
  );
  const vals = steps.map(decode);
  check(hex(vals[0]) === trialWasm, "uploaded code");
  function arm(guarded: boolean) {
    const start = guarded ? 3 : 1,
      open = guarded ? 6 : 5,
      close = guarded ? 7 : 8;
    const stage: string = vals[start],
      a = vals[start + 1],
      r = vals[close] as Record<
        | "usd_paid"
        | "seized"
        | "received"
        | "residual"
        | "borrower_shares"
        | "borrower_debt"
        | "backstop_shares"
        | "rate"
        | "cash_before"
        | "cash_after",
        bigint
      > & { pool: string; filler: string };
    const { pool, usd, stock } = a as { pool: string; usd: string; stock: string };
    const principal = guarded ? (((bid * 95n) / 100n) * 9n) / 10n : 70000000n;
    check(
      [pool, stage, stock, usd].every((k) => /^C[A-Z2-7]{55}$/.test(k)) &&
        a.backstop === deployment.backstop &&
        a.user === borrower &&
        a.protected === guarded &&
        a.principal === principal &&
        pool === r.pool,
      "pool parameters",
    );
    const events = (i: number) => readEvents(steps[i].preimage);
    const find = (i: number, asset: string, op: string, from: unknown, to?: string) => {
      const matches = events(i).filter(
        (e) =>
          e.contract === asset &&
          e.topics[0] === op &&
          e.topics[1] === from &&
          (to === undefined || e.topics[2] === to),
      );
      check(matches.length === 1, op);
      return matches[0].data;
    };
    check(
      find(start + 1, stock, "transfer", borrower, pool).amount === quantity &&
        find(start + 1, usd, "transfer", pool, borrower).amount === principal &&
        find(start + 1, usd, "mint", stage).amount === bid,
      "funding",
    );
    const [pct, auction] = find(open, pool, "new_auction", 0, borrower);
    check(
      pct === 100 &&
        auction.lot[stock] === quantity &&
        auction.bid[usd] === principal &&
        auction.block === steps[open].ledger + 1 &&
        vals[open] === auction.block,
      "full auction",
    );
    const ticks = steps[close].ledger - auction.block;
    check(ticks > 0 && ticks < 400, "auction time");
    const [filler, percent, filled] = find(close, pool, "fill_auction", 0, borrower);
    check(
      filler === r.filler && borrower !== filler && percent === 100n && filled.lot[stock] === r.seized,
      "full fill",
    );
    const lot = (quantity * BigInt(Math.min(ticks, 200))) / 200n;
    const debtShares = ceil(principal * BigInt(Math.min(400 - ticks, 200)), 200n);
    check(
      lot === r.seized && debtShares === filled.bid[usd] && r.backstop_shares === principal - debtShares,
      "Blend auction curve",
    );
    const paid: bigint = r.usd_paid,
      received = (bid * lot) / quantity,
      residual = ceil(r.backstop_shares * r.rate, scale);
    check(
      r.rate >= scale &&
        r.borrower_debt === 0n &&
        r.borrower_shares === quantity - lot &&
        received === r.received &&
        r.residual === residual &&
        paid === ceil(debtShares * r.rate, scale) &&
        paid > 0n &&
        received >= paid &&
        r.cash_before === 2000000000n - principal &&
        r.cash_after - r.cash_before === paid,
      "balances",
    );
    const advance: bigint = find(close, usd, "transfer", filler, pool).amount;
    const refund: bigint = find(close, usd, "transfer", pool, stage).amount;
    check(
      advance === 100000000n &&
        advance - refund === paid &&
        find(close, stock, "transfer", pool, stage).amount === lot &&
        find(close, usd, "transfer", stage, filler).amount === refund + received,
      "cash and collateral transfers",
    );
    if (residual > 0n)
      check(find(close, pool, "bad_debt", borrower, usd) === r.backstop_shares, "backstop transfer");
    return {
      pool,
      stage,
      filler: String(filler),
      principal,
      paid,
      received,
      residual,
      lot,
      ticks,
      seconds: steps[close].time - steps[open].time,
      loan: steps[start + 1],
      auction: steps[open],
      fill: steps[close],
    };
  }
  const control = arm(false),
    protectedArm = arm(true);
  check(
    control.pool !== protectedArm.pool &&
      control.stage !== protectedArm.stage &&
      control.filler === protectedArm.filler,
    "paired pools",
  );
  return [control, protectedArm];
}

export async function verifyTrial(
  run: Trial,
  onProgress = (n: number) => {
    void n;
  },
) {
  const [plain, guard] = replayTrial(run);
  const h = deployment.wasm;
  for (const side of [plain, guard]) {
    const [admin, pool] = await Promise.all([codeOf(side.stage), codeOf(side.pool)]);
    check(admin === trialWasm && pool === h.blend_pool_v2, "deployed code");
  }
  let done = 0;
  for (let i = 0; i < run.steps.length; i += 3) {
    await Promise.all(
      run.steps.slice(i, i + 3).map(async (s, j) => {
        const k = i + j;
        const f = await confirmedCall(s, k >= 7 ? guard.filler : run.borrower);
        const side = s.label.startsWith("protected") ? guard : plain;
        if (k === 0) check(f.type === "hostFunctionTypeUploadContractWasm", "upload");
        else if (s.label.endsWith("create")) {
          if (f.type !== "hostFunctionTypeCreateContractV2") throw Error("Deployment unavailable");
          const { constructorArgs, executable } = f.createContractV2;
          const v = constructorArgs.map((x) => scValToNative(x));
          check(
            executable.type === "contractExecutableWasm" &&
              hex(executable.wasmHash.value) === trialWasm &&
              v[0] === run.borrower &&
              hex(v[1]) === h.share_token &&
              hex(v[2]) === h.blend_pool_v2 &&
              hex(v[3]) === h.demo_feed &&
              v[4] === deployment.backstop &&
              v[5] === (side === guard),
            "constructor",
          );
        } else {
          if (f.type !== "hostFunctionTypeInvokeContract") throw Error("Missing call");
          const call = f.invokeContract;
          check(
            Address.fromScAddress(call.contractAddress).toString() === side.stage &&
              call.functionName.toString() === s.label.split("-")[1] &&
              (k < 7 ? call.args.length === 0 : scValToNative(call.args[0]) === side.filler),
            "invocation",
          );
        }
        onProgress(++done);
      }),
    );
  }
  return done;
}
