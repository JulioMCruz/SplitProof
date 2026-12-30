import { check, decode, verifySteps, type Recording } from "./late-check.ts";

const order = ["upload","oracle_upload","stock","stage","admin","open","arm_schedule","reverse_price","overdue","blocked","pay_back"];
const methods = ["","","","","set_admin","open","arm_schedule","reverse_price","count_age","borrow","pay_back"];
const unit = 10_000_000n;
type Early = Recording & {oracleDigest:string; countLimit:number};

export function earlyReplay(run:Early) {
  const v=decode(run,order,true);
  const digest=Array.from(v[1] as Uint8Array,b=>b.toString(16).padStart(2,"0")).join("");
  check(digest===run.oracleDigest && run.countLimit===60,"code / limit");
  const scene=v[5], start=run.steps[5].time;
  const age=(i:number)=>run.steps[i].time-start;
  check(scene.guarded!==scene.careful && scene.story===0,"pools");
  check(v[6]===BigInt(start+35) && v[7][0]===10n**18n/8n && age(7)<35,"schedule / reverse split");
  check(v[8][0]===BigInt(start) && age(8)>=35 && age(9)<60,"before expiry");
  for (const i of [7,8,10]) {
    const view=i===10?v[i]:v[i][1];
    check(["registry","oracle","feed","guarded","careful","stock","usd"].every(k=>view.scene[k]===scene[k]) &&
      view.now===BigInt(run.steps[i].time) && view.shares_per_token===10n**18n &&
      view.share_price===60412800000n && view.careful.price===view.share_price &&
      view.guarded.price===(i===7?view.share_price:0n) &&
      view.oracle_status===(i===7?0:age(i)>60?9:13),"price / status");
    check(view.guarded.collateral===10n*unit && view.careful.collateral===10n*unit &&
      view.guarded.debt/unit===(i===10?3900n:4000n) &&
      view.careful.debt/unit===(i===10?24000n:4000n),"balances");
  }
  check(v[9].careful===0 && v[9].guarded===1,"loan outcome");
  return v;
}
export function verifyEarly(run:Early,progress=(_n:number)=>{}) {
  return verifySteps(run,earlyReplay(run),methods,20000n*unit,progress,run.oracleDigest);
}
