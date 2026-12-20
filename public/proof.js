// Browser verifier: standard WebCrypto, no network requests.
const utf=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
const sha=async s=>hex(await crypto.subtle.digest("SHA-256",utf.encode(s)));
const pair=(l,r)=>sha("SA-NODE-1\n"+l+"\n"+r+"\n");
const unhex=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
export async function verifyDisclosure(proof,pem){
 try{
  if(typeof proof!=="string"||proof.length>8192||!proof.endsWith("\n")||/[^\x20-\x7e\n]/.test(proof))throw Error("Invalid proof encoding");
  const a=proof.slice(0,-1).split("\n");
  const keys=["mode","created","head","count","root","signature","index","claim","program","amount","status","confirmations","pool","salt","path"];
  if(a.length!==16||a[0]!=="SA-PROOF-1")throw Error("Invalid format");
  const x={};keys.forEach((k,i)=>{if(!a[i+1].startsWith(k+"="))throw Error("Wrong field order");x[k]=a[i+1].slice(k.length+1)});
  const h=s=>/^[a-f0-9]{64}$/.test(s), uuid=s=>/^[a-z0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s)&&/^[a-f0-9-]+$/.test(s);
  const integer=s=>/^(0|[1-9][0-9]*)$/.test(s)&&Number.isSafeInteger(Number(s));
  if(!["demo","testnet"].includes(x.mode)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x.created)||!Number.isFinite(Date.parse(x.created))||!h(x.head)||!h(x.root)||!/^[a-f0-9]{128}$/.test(x.signature)||!integer(x.count)||!integer(x.index)||!uuid(x.claim)||!uuid(x.program)||!integer(x.amount)||Number(x.amount)<1||Number(x.amount)>2100000000000000||!h(x.salt))throw Error("Invalid field value");
  const pending=x.status==="pending"&&x.confirmations==="-1"&&x.pool==="none";
  const simulated=x.mode==="demo"&&x.status==="simulated"&&x.confirmations==="0"&&x.pool==="simulated";
  const verified=x.mode==="testnet"&&x.status==="verified"&&integer(x.confirmations)&&Number(x.confirmations)>0&&["orchard","ironwood"].includes(x.pool);
  if(!pending&&!simulated&&!verified)throw Error("Invalid settlement status");
  let n=Number(x.count),p=Number(x.index);
  if(n<1||n>1000000||p>=n)throw Error("Invalid tree bounds");
  const path=x.path?x.path.split(","):[];let step=0,digest=await sha("SA-LEAF-1\n"+a.slice(8,15).join("\n")+"\n");
  const leafHash=digest;
  while(n>1){const sibling=path[step++];if(!sibling||!h(sibling)||(p%2===0&&p+1===n&&sibling!==digest))throw Error("Invalid Merkle path");
    digest=p%2===0?await pair(digest,sibling):await pair(sibling,digest);p=Math.floor(p/2);n=Math.ceil(n/2);}
  if(step!==path.length||digest!==x.root)throw Error("Merkle root mismatch");
  const keyData=pem.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s/g,"");
  const key=await crypto.subtle.importKey("spki",Uint8Array.from(atob(keyData),c=>c.charCodeAt(0)),{name:"Ed25519"},false,["verify"]);
  if(!await crypto.subtle.verify("Ed25519",key,unhex(x.signature),utf.encode(a.slice(0,6).join("\n")+"\n")))throw Error("Issuer signature mismatch");
  return {valid:true,fields:x,leafHash};
 }catch(e){return {valid:false,reason:e.message||"Verification failed"}}
}
