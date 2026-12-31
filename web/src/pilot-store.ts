import {append,slot,type Point,type Log} from "./pilot-metrics.ts";

export type Storage = {
  read(path:string):Promise<Log|null>;
  keys(prefix:string):Promise<string[]>;
  create(path:string,body:string):Promise<void>;
};
export const legacy=(day:string)=>"splitproof/pilot-v1/"+day+".json";
const prefix=(day:string)=>"splitproof/pilot-v2/"+day+"/";
const path=(day:string,m:number)=>prefix(day)+String(m).padStart(3,"0")+".json";

function validate(log:Log,day:string,last=389){
  const checked:Log={};
  for(const [key,p] of Object.entries(log)){
    const s=slot(p.time);
    if(!s||s.day!==day||s.minute!==p.minute||String(p.minute)!==key||p.minute>last||!append(checked,p))
      throw Error("Invalid pilot checkpoint");
  }
  return checked;
}

// One create-only object per slot. Read the latest cumulative checkpoint,
// plus any concurrent winners omitted by that writer's earlier listing.
export async function loadDay(store:Storage,day:string){
  const [old,keys]=await Promise.all([store.read(legacy(day)),day==="preflight"?[]:store.keys(prefix(day))]);
  const log=validate(old??{},day);
  for(const key of keys.sort().reverse()){
    const m=Number(key.slice(prefix(day).length,-5));
    if(!Number.isInteger(m)||m<0||m>389||key!==path(day,m))throw Error("Unexpected pilot key");
    if(log[m])continue;
    const body=await store.read(key);
    if(!body||!body[m])throw Error("Missing pilot checkpoint");
    const checkpoint=validate(body,day,m);
    for(const p of Object.values(checkpoint)){
      if(log[p.minute] && JSON.stringify(log[p.minute])!==JSON.stringify(p))throw Error("Conflicting pilot data");
      if(!log[p.minute])append(log,p);
    }
  }
  return log;
}

export async function record(store:Storage,day:string,point:Point,diagnose?:(stage:string,attempt:number,kind:string)=>void){
  const {minute}=point;
  validate({[minute]:point},day);
  const key=path(day,minute);
  for(let attempt=0;;attempt++){
    let stage="read";
    try{
      const log=await loadDay(store,day);
      if(log[minute]){diagnose?.("duplicate",attempt,"existing");return false}
      // A slow previous tick may finish after its successor.
      for(const k of Object.keys(log))if(Number(k)>minute)delete log[k];
      append(log,point);
      stage="write";
      await store.create(key,JSON.stringify(log));
      return true;
    }catch(e){
      diagnose?.(stage,attempt,e instanceof Error?e.constructor.name:"unknown");
      if(attempt===2)throw e;
      await new Promise(resolve=>setTimeout(resolve,200*(attempt+1)));
    }
  }
}
