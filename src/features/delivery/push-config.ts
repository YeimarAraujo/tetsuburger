import "server-only";
import {createECDH,createPrivateKey} from "node:crypto";
export function pushConfig(){
  const e=process.env;
  let android=false,web=false;
  try {
    android=!!e.FIREBASE_PROJECT_ID && !!e.FIREBASE_CLIENT_EMAIL?.endsWith("@"+e.FIREBASE_PROJECT_ID+".iam.gserviceaccount.com") &&
      createPrivateKey(e.FIREBASE_PRIVATE_KEY?.replace(/\\n/g,"\n")??"").asymmetricKeyType==="rsa";
  }catch{android=false;}
  try{
    const c=createECDH("prime256v1");
    c.setPrivateKey(Buffer.from(e.DELIVERY_VAPID_PRIVATE_KEY??"","base64url"));
    web=c.getPublicKey().toString("base64url")===process.env.NEXT_PUBLIC_DELIVERY_VAPID_KEY && /^(mailto:|https:\/\/)/.test(e.DELIVERY_VAPID_SUBJECT??"");
  }catch{web=false;}
  return {android,web,worker:!!e.DELIVERY_PUSH_WORKER_SECRET};
}
