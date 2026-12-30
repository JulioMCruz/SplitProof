import { check, decode, verifySteps, type Recording } from "./late-check.ts";

const order = ["upload","stock","stage","admin","open","fresh","before","reverse_price",
  "expired","blocked","debts","pay_back","crash_open","change_one","crash_price","strike","auction"];
const methods = ["","","","set_admin","open","count_age","borrow","reverse_price",
  "count_age","borrow","count_age","pay_back","open","change_one","count_age","strike","count_age"];
const one = 10n ** 18n;
const unit = 10n ** 7n;

// The fixture supplies the hypothetical split ratio. The primary count never changes.
export function missingReplay(run: Recording) {
  const v = decode(run, order);
  const at = (i: number) => BigInt(run.steps[i].time);
  const checked = at(4);
  check(v[4].guarded !== v[4].careful && v[4].story === 0 && v[12].story === 2 &&
    v[12].guarded !== v[4].guarded && v[12].registry !== v[4].registry, "independent scenes");
  check(v[7][0] === one / 8n && v[7][1].now - checked <= 60n, "reverse split");
  const base = 7551600000n;
  const high = 8n * base;
  for (const i of [5,7,8,10,11,14,16]) {
    const view = i === 11 ? v[i] : v[i][1];
    const crash = i >= 14;
    const scene = crash ? v[12] : v[4];
    const expired = !crash && i >= 8;
    const share = crash ? 2263700000n : i === 5 ? base : high;
    if (i !== 7 && i !== 11) check(v[i][0] === (crash ? at(12) : checked), order[i]);
    check(view.now === at(i) && view.shares_per_token === one && view.share_price === share &&
      ["registry","oracle","feed","guarded","careful","stock","usd"].every(k => view.scene[k] === scene[k]) &&
      view.guarded.price === (expired ? 0n : share) && view.careful.price === (crash ? 0n : share) &&
      view.oracle_status === (expired ? 9 : 0), order[i]);
    if (expired) check(view.now - checked > 60n, "count age");
    if (!crash) {
      check(view.guarded.collateral === 10n * unit && view.careful.collateral === 10n * unit &&
        view.guarded.debt / unit === (i === 11 ? 3900n : 4000n) &&
        view.careful.debt / unit === (i >= 10 ? 24000n : 4000n), "balances");
    }
  }
  for (const [i,a,b] of [[6,1205,1205],[9,0,1],[15,1,0]]) {
    check(v[i].careful === a && v[i].guarded === b, order[i]);
  }
  check(!v[14][1].guarded.in_liquidation && v[16][1].guarded.in_liquidation &&
    !v[16][1].careful.in_liquidation, "auction");
  return v;
}

export function verifyMissing(run: Recording, progress = (_n: number) => {}) {
  return verifySteps(run, missingReplay(run), methods, 20_000n * unit, progress);
}
