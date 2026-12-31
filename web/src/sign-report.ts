import {createPrivateKey,createPublicKey,sign} from "node:crypto";
import pin from "./report-key.json" with {type:"json"};
import {message} from "./report-codec.ts";

export function seal<T extends object>(body:T, secret=process.env.SPLITPROOF_REPORT_KEY, expected=pin) {
  if(!secret)throw Error("Signing unavailable");
  const key=createPrivateKey({key:Buffer.from(secret,"base64"),type:"pkcs8",format:"der"});
  if(key.asymmetricKeyType!=="ed25519"||createPublicKey(key).export({type:"spki",format:"der"}).toString("base64")!==expected.spki)
    throw Error("Unexpected signing key");
  const payload={...body,issuer:"splitproof.cc",issuedAt:Math.floor(Date.now()/1000),keyId:expected.keyId,signatureVersion:1};
  return {...payload,signature:sign(null,message(payload),key).toString("base64")};
}
export function signed(body:object,status=200,ttl=0) {
  const headers={"Access-Control-Allow-Origin":"*","Cache-Control":"no-store"};
  try{return Response.json(seal(body),{status,headers:{...headers,
    "Vercel-CDN-Cache-Control":ttl>0?"public, s-maxage="+ttl:"no-store"}})}
  catch{return Response.json({state:"hold",reason:"Signature unavailable.",availableCents:null,advisoryOnly:true,poolCalled:false},{status:503,headers})}
}
