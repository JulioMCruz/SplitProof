import {
  Account,
  Address,
  Asset,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { cashIssuer, decimal, pools, units } from "./exit-model.ts";
import { poolExposure } from "../../sdk/src/pool-exposure.ts";
import { READER } from "./stage.ts";
import control from "./observed-book.json" with { type: "json" };

export const examples = [
  { id: pools[0], label: "Blend · Fixed v2.1" },
  { id: "CCCCIQSDILITHMM7PBSLVDT5MISSY7R26MNZXCX4H7J5JQ5FPIYOGYFS", label: "Blend · YieldBlox" },
  { id: pools[1], label: "BLNT · Fixed V3" },
  { id: "CAUTPSQDAJEUV5XEU3EXFVYRGDJLEJGVTFJCFZCSPTDCREAMZ573VF4D", label: "BLNT · YieldBlent" },
];
const v2 = "a41fc53d6753b6c04eb15b021c55052366a4c8e0e21bc72700f461264ec1350e";
const families = [
  {
    name: "Blend v2.1",
    factory: "CACUXRNBUFV7BFPKUDLVJFQI6H7EHHNSJPOFJSCWJCYUUYMORM6C63AL",
    hash: v2,
    backstop: "CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ",
  },
  {
    name: "Blend v2",
    factory: "CDSYOAVXFY7SM5S64IZPPPYB4GVGGLMQVFREPSQQEZVIWXX5R23G4QSU",
    hash: v2,
    backstop: "CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7",
  },
  {
    name: "BLNT V3 · Blend derivative",
    factory: "CAKLFWAHB2RIYRBSPUL6EH43AIQ5ILBEM7HTMWYSJRL7PHZQ676KMCV5",
    hash: "0e4f8f45b94e6b0d017a496ac5620ad0e3f866533cf45acd2b070bedda1e7356",
    backstop: "CAHCUKBPTW5DR5RNXOHCTJD5U76A6EEZXYZAQFRQEEQRXQ3CRUZ6Z3MO",
  },
];
const xlm = Asset.native().contractId(Networks.PUBLIC),
  usdc = new Asset("USDC", cashIssuer).contractId(Networks.PUBLIC);
const urls = ["https://mainnet.sorobanrpc.com", "https://soroban-rpc.mainnet.stellar.gateway.fm"];
const scale = 1000000000000n;
const ceil = (x: bigint) => (x + scale - 1n) / scale;
const hex = (v: Uint8Array) => Array.from(v, (b) => b.toString(16).padStart(2, "0")).join("");
const clock = () => Math.floor(Date.now() / 1000);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
function requireData(ok: unknown, why: string): asserts ok {
  if (!ok) throw Error(why);
}
const tagKey = (tag: string, id: string) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(tag), new Address(id).toScVal()]);
const key = (id: string, tag?: string, sub?: string) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(id).toScAddress(),
      durability: xdr.ContractDataDurability.persistent,
      key: tag
        ? sub
          ? tagKey(tag, sub)
          : xdr.ScVal.scvSymbol(tag)
        : xdr.ScVal.scvLedgerKeyContractInstance(),
    }),
  );
type Raw = { key: string; raw: string; last: number };
type Quote = {
  amount: string;
  ledger: number;
  records: {
    source_asset_type: string;
    source_amount: string;
    destination_asset_type: string;
    destination_asset_issuer: string;
    destination_asset_code: string;
    destination_amount: string;
  }[];
};
type Feed = { asset: string; oracle: string; ledger: number; raw: string };
export type Observation = {
  kind: "blend-screen-v1";
  network: "public";
  pool: string;
  accounts: string[];
  ledger: number;
  at: number;
  entries: Raw[];
  quotes: Quote[];
  feed: Feed[];
  source: string;
};
export function validateInput(pool: string, accounts: string[]) {
  requireData(StrKey.isValidContract(pool), "Enter a Stellar pool contract beginning with C.");
  requireData(
    accounts.length <= 10 &&
      new Set(accounts).size === accounts.length &&
      accounts.every((k) => StrKey.isValidContract(k) || StrKey.isValidEd25519PublicKey(k)),
    "Enter up to ten distinct public G or C addresses.",
  );
}
function decode(snapshot: Observation) {
  const { pool, accounts, ledger } = snapshot;
  validateInput(pool, accounts);
  requireData(
    snapshot.kind === "blend-screen-v1" &&
      snapshot.network === "public" &&
      urls.includes(snapshot.source) &&
      Number.isSafeInteger(ledger) &&
      ledger > 0 &&
      Number.isSafeInteger(snapshot.at) &&
      snapshot.at > 0,
    "Invalid snapshot",
  );
  const index = new Map<string, xdr.ScVal>();
  for (const e of snapshot.entries) {
    const ek = xdr.LedgerKey.fromXDR(e.key, "base64"),
      ed = xdr.LedgerEntryData.fromXDR(e.raw, "base64");
    requireData(ek.type === "contractData" && ed.type === "contractData", "Invalid contract storage");
    const k = ek.contractData,
      data = ed.contractData;
    requireData(
      e.last > 0 &&
        e.last <= ledger &&
        !index.has(e.key) &&
        k.contract.toXDR("base64") === data.contract.toXDR("base64") &&
        k.key.toXDR("base64") === data.key.toXDR("base64") &&
        k.durability === data.durability,
      "Unexpected ledger entry",
    );
    index.set(e.key, data.val);
  }
  const read = (id: string, tag: string, sub?: string) => {
    const v = index.get(key(id, tag, sub).toXDR("base64"));
    return v ? scValToNative(v) : null;
  };
  const stored = index.get(key(pool).toXDR("base64"));
  requireData(stored?.type === "scvContractInstance", "Pool instance unavailable");
  const instance = stored.instance;
  requireData(instance?.executable.type === "contractExecutableWasm", "Pool instance is unavailable.");
  const hash = hex(instance.executable.wasmHash.value);
  const info = Object.fromEntries(
    (instance.storage ?? []).map((item) => [scValToNative(item.key), scValToNative(item.val)]),
  );
  const family = families.find(
    (f) => f.backstop === info.Backstop && f.hash === hash && read(f.factory, "Contracts", pool) === true,
  );
  requireData(family, "Unrecognized program or missing factory record. No decision.");
  const oracle = info.Config.oracle,
    status = info.Config.status;
  requireData(
    StrKey.isValidContract(oracle) && Number.isInteger(status) && typeof info.Name === "string",
    "Invalid pool configuration",
  );
  const reserves: string[] = read(pool, "ResList");
  requireData(
    Array.isArray(reserves) &&
      reserves.length > 0 &&
      new Set(reserves).size === reserves.length &&
      reserves.every((a) => StrKey.isValidContract(a)),
    "Invalid reserve list",
  );
  const reserve = (asset: string) => {
    const i = reserves.indexOf(asset);
    if (i < 0) return null;
    const data = read(pool, "ResData", asset),
      config = read(pool, "ResConfig", asset);
    requireData(
      config?.index === i &&
        config.decimals === 7 &&
        data?.b_rate > 0n &&
        data.d_rate > 0n &&
        data.d_supply >= 0n &&
        data.b_supply >= 0n,
      "Incomplete reserve data",
    );
    return {
      i,
      enabled: config.enabled === true,
      cf: config.c_factor,
      lf: config.l_factor,
      br: BigInt(data.b_rate),
      dr: BigInt(data.d_rate),
      supplied: decimal((data.b_supply * BigInt(data.b_rate)) / scale),
      borrowed: decimal(ceil(data.d_supply * BigInt(data.d_rate))),
      updated: Number(data.last_time),
    };
  };
  const a = reserve(xlm),
    b = reserve(usdc);
  const rows: { account: string; xlm: string; debt: string }[] = [];
  const excluded: { account: string; reason: string }[] = [];
  for (const account of accounts) {
    const p = read(pool, "Positions", account);
    if (
      !p ||
      !a ||
      !b ||
      Object.keys(p.collateral).join() !== String(a.i) ||
      Object.keys(p.liabilities).join() !== String(b.i) ||
      p.collateral[a.i] <= 0n ||
      p.liabilities[b.i] <= 0n
    ) {
      excluded.push({ account, reason: p ? "Different asset mix or no open debt" : "No active entry" });
      continue;
    }
    const amount = (BigInt(p.collateral[a.i]) * a.br) / scale;
    requireData(amount > 0n, "Dust collateral");
    rows.push({ account, xlm: decimal(amount), debt: decimal(ceil(BigInt(p.liabilities[b.i]) * b.dr)) });
  }
  return {
    pool,
    ledger,
    family,
    admin:
      typeof info.Admin === "string" &&
      (StrKey.isValidContract(info.Admin) || StrKey.isValidEd25519PublicKey(info.Admin))
        ? info.Admin
        : null,
    oracle: oracle as string,
    status: status as number,
    name: info.Name as string,
    reserves,
    rows,
    excluded,
    a,
    b,
    at: snapshot.at,
  };
}
function amounts(rows: { xlm: string }[]) {
  return rows.length
    ? [...new Set([...rows.map((x) => x.xlm), decimal(rows.reduce((n, t) => n + units(t.xlm), 0n))])]
    : [];
}
function best(q: Quote, ledger: number) {
  requireData(q.ledger === ledger && q.records.length > 0, "A same-ledger route is missing.");
  let max = 0n;
  for (const p of q.records) {
    requireData(
      p.source_asset_type === "native" &&
        p.source_amount === q.amount &&
        p.destination_asset_type === "credit_alphanum4" &&
        p.destination_asset_code === "USDC" &&
        p.destination_asset_issuer === cashIssuer &&
        /^\d+\.\d{7}$/.test(p.destination_amount),
      "Route mismatch",
    );
    const n = units(p.destination_amount);
    if (n > max) max = n;
  }
  requireData(max > 0n, "No proceeds");
  return decimal(max);
}
export function replayPool(snapshot: Observation, shockBps = 0, requested = "0") {
  const d = decode(snapshot),
    { a, b, rows } = d;
  function unavailable(reason: string) {
    return { ...d, reason, book: null, model: null, prices: null, positions: [] };
  }
  if (d.status !== 0 && d.status !== 1)
    return unavailable("Pool status " + d.status + " restricts new borrowing.");
  if (!a?.enabled || !b?.enabled || a.cf <= 0 || b.lf <= 0)
    return unavailable("This screen requires enabled XLM collateral and USDC debt.");
  if (!rows.length) return unavailable("No matching position in this sample. Pool balances are shown below.");
  if (snapshot.feed.length !== 2 || snapshot.quotes.length === 0)
    return unavailable("Could not align prices and routes. Refresh the pool.");
  const prices = [xlm, usdc].map((asset) => {
    const f = snapshot.feed.find((f) => f.asset === asset);
    requireData(f && f.oracle === d.oracle && Math.abs(f.ledger - d.ledger) <= 3, "Oracle ledger mismatch");
    const v = scValToNative(xdr.ScVal.fromXDR(f.raw, "base64"));
    requireData(v.price > 0n && v.timestamp > 0n, "No price");
    return { price: BigInt(v.price), at: Number(v.timestamp) };
  });
  if (prices.some((x) => snapshot.at - x.at > 900 || x.at > snapshot.at + 5))
    return unavailable("An oracle observation falls outside the 15-minute screen.");
  const sizes = amounts(rows);
  requireData(
    sizes.length === snapshot.quotes.length && sizes.every((s, i) => snapshot.quotes[i].amount === s),
    "Quote sizes do not match positions",
  );
  const quotes = new Map(snapshot.quotes.map((q) => [q.amount, best(q, d.ledger)]));
  const positions = rows.map((r) => ({ ...r, quote: quotes.get(r.xlm)! }));
  // Both SEP-40 prices originate at one feed. Work with the ratio to cancel
  // feed decimals; round collateral down and the denominator up.
  const x = prices[0].price,
    u = prices[1].price,
    base = 10000000n;
  const args = {
    positions,
    together: quotes.get(decimal(rows.reduce((n, r) => n + units(r.xlm), 0n)))!,
    xlmPrice: decimal((x * base) / u),
    usdcPrice: "1",
    collateralFactor: a.cf,
    liabilityFactor: b.lf,
    requested,
    shockBps,
  };
  return {
    ...d,
    reason: null,
    prices: { ratio: args.xlmPrice, at: Math.min(...prices.map((p) => p.at)) },
    positions,
    book: args,
    model: poolExposure(args),
  };
}
async function quote(amount: string): Promise<Quote> {
  const params = new URLSearchParams({
    source_asset_type: "native",
    source_amount: amount,
    destination_assets: "USDC:" + cashIssuer,
  });
  const res = await fetch("https://horizon.stellar.org/paths/strict-send?" + params, {
    signal: AbortSignal.timeout(7000),
    redirect: "error",
    cache: "no-store",
  });
  requireData(res.ok, "Horizon unavailable");
  return {
    amount,
    ledger: Number(res.headers.get("latest-ledger")),
    records: (await res.json())._embedded.records,
  };
}
async function price(server: rpc.Server, oracle: string, asset: string): Promise<Feed> {
  const tx = new TransactionBuilder(new Account(READER, "0"), {
    fee: "100",
    networkPassphrase: Networks.PUBLIC,
  })
    .addOperation(new Contract(oracle).call("lastprice", tagKey("Stellar", asset)))
    .setTimeout(30)
    .build();
  const r = await server.simulateTransaction(tx);
  requireData(rpc.Api.isSimulationSuccess(r) && r.result, "Oracle not available");
  return { asset, oracle, ledger: r.latestLedger, raw: r.result.retval.toXDR("base64") };
}
async function sample(server: rpc.Server, pool: string) {
  const top = (await server.getLatestLedger()).sequence;
  const events = await server.getEvents({
    startLedger: top - 9000,
    endLedger: top,
    limit: 150,
    filters: [
      {
        type: "contract",
        contractIds: [pool],
        topics: [
          [xdr.ScVal.scvSymbol("borrow").toXDR("base64"), new Address(usdc).toScVal().toXDR("base64"), "*"],
        ],
      },
    ],
  });
  return [...new Set(events.events.reverse().map((e) => String(scValToNative(e.topic[2]))))].slice(0, 10);
}
export async function capturePool(
  pool: string,
  addresses: string[] = [],
  progress = (message: string) => {
    void message;
  },
): Promise<Observation> {
  validateInput(pool, addresses);
  let failed: unknown;
  let partial: Observation | undefined;
  for (const source of urls) {
    try {
      const server = new rpc.Server(source, { timeout: 8500 });
      const network = await server.getNetwork();
      requireData(network.passphrase === Networks.PUBLIC, "Expected Stellar mainnet");
      // Retry the same accounts only. Never combine quotes or balances across RPCs.
      const accounts = partial
        ? partial.accounts
        : addresses.length
          ? addresses
          : pool === pools[0]
            ? control.accounts.map((r) => r.account)
            : await sample(server, pool);
      validateInput(pool, accounts);
      const keys = [
        key(pool),
        key(pool, "ResList"),
        ...families.map((f) => key(f.factory, "Contracts", pool)),
        ...[xlm, usdc].flatMap((a) => [key(pool, "ResConfig", a), key(pool, "ResData", a)]),
        ...accounts.map((a) => key(pool, "Positions", a)),
      ];
      const attempts = partial ? 2 : 5;
      if (partial) progress("Rechecking the same accounts with a second Stellar RPC…");
      for (let attempt = 0; attempt < attempts; attempt++) {
        progress(
          attempt
            ? "Matching the Horizon ledger · attempt " + (attempt + 1)
            : "Checking pool registration and positions…",
        );
        const r = await server.getLedgerEntries(...keys);
        const snapshot: Observation = {
          kind: "blend-screen-v1",
          network: "public",
          source,
          at: clock(),
          pool,
          accounts,
          ledger: r.latestLedger,
          entries: r.entries.map((e) => ({
            key: e.key.toXDR("base64"),
            raw: e.val.toXDR("base64"),
            last: e.lastModifiedLedgerSeq ?? 0,
          })),
          quotes: [],
          feed: [],
        };
        const d = decode(snapshot);
        if (!d.rows.length || !d.a?.enabled || !d.b?.enabled || ![0, 1].includes(d.status)) return snapshot;
        partial = snapshot;
        try {
          const [quotes, feed] = await Promise.all([
            Promise.all(amounts(d.rows).map(quote)),
            Promise.all([xlm, usdc].map((a) => price(server, d.oracle, a))),
          ]);
          if (
            quotes.every((q) => q.ledger === d.ledger && q.records.length) &&
            feed.every((f) => Math.abs(f.ledger - d.ledger) <= 3)
          ) {
            const complete = { ...snapshot, quotes, feed, at: clock() };
            replayPool(complete);
            return complete;
          }
        } catch {
          /* Never mix this attempt with a later ledger. */
        }
        if (attempt + 1 < attempts) await pause(850);
      }
      // An incomplete snapshot can show balances only. Try the other RPC before returning it.
    } catch (error) {
      failed = error;
    }
  }
  if (partial) return partial;
  throw failed instanceof Error ? failed : Error("Pool unavailable");
}
