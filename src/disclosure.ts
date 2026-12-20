import { createHash, createHmac, sign, verify } from "node:crypto";
type Row = Record<string, any>;
const hash=(s:string)=>createHash("sha256").update(s,"utf8").digest("hex");
const node=(l:string,r:string)=>hash("SA-NODE-1\n"+l+"\n"+r+"\n");
const hex=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const integer=(s:string)=>/^(0|[1-9][0-9]*)$/.test(s)&&Number.isSafeInteger(Number(s));
export const emptyRoot=hash("SA-EMPTY-1\n");
export function buildTree(records:Row[],key:string){
  const leaves=records.map(r=>{
    const salt=createHmac("sha256",key).update("SA-SALT-1:"+r.id).digest("hex");
    return ["claim="+r.id,"program="+r.program_id,"amount="+r.amount_zat,"status="+r.status,"confirmations="+(r.confirmations??-1),"pool="+(r.pool??"none"),"salt="+salt].join("\n")+"\n";
  });
  const levels=[leaves.map(l=>hash("SA-LEAF-1\n"+l))];
  while(levels.at(-1)!.length>1){
    const prev=levels.at(-1)!;const next=[];
    for(let i=0;i<prev.length;i+=2)next.push(node(prev[i],prev[i+1]??prev[i]));
    levels.push(next);
  }
  return {leaves,levels,root:levels.at(-1)![0]??emptyRoot};
}
// Strict text format, signed manifest and salted per-record commitment.
// This authenticates a claim in an issuer snapshot, not blockchain finality.
export function createDisclosure(records:Row[],key:string,privateKey:string,mode:string,head:string,id:string){
  const index=records.findIndex(r=>r.id===id);
  if(index<0)throw new Error("Claim not in snapshot.");
  const t=buildTree(records,key);
  const manifest=["SA-PROOF-1","mode="+mode,"created="+new Date().toISOString(),"head="+head,"count="+records.length,"root="+t.root].join("\n")+"\n";
  const signature=sign(null,Buffer.from(manifest),privateKey).toString("hex");
  const siblings=[];let pos=index;
  for(const level of t.levels.slice(0,-1)){
    siblings.push(level[pos^1]??level[pos]);pos=Math.floor(pos/2);
  }
  return manifest+"signature="+signature+"\nindex="+index+"\n"+t.leaves[index]+"path="+siblings.join(",")+"\n";
}
export function inspectDisclosure(proof:string){
  if(typeof proof!=="string"||proof.length>8192||!proof.endsWith("\n")||/[^\x20-\x7e\n]/.test(proof))throw new Error("Invalid proof encoding.");
  const a=proof.slice(0,-1).split("\n");
  const keys=["mode","created","head","count","root","signature","index","claim","program","amount","status","confirmations","pool","salt","path"];
  if(a.length!==16||a[0]!=="SA-PROOF-1")throw new Error("Invalid proof format.");
  const x:Record<string,string>={};keys.forEach((k,i)=>{if(!a[i+1].startsWith(k+"="))throw new Error("Invalid field order.");x[k]=a[i+1].slice(k.length+1);});
  if(!["demo","testnet"].includes(x.mode)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x.created)||!Number.isFinite(Date.parse(x.created))||!hex.test(x.head)||!hex.test(x.root)||!/^[a-f0-9]{128}$/.test(x.signature)||!integer(x.count)||!integer(x.index)||!uuid.test(x.claim)||!uuid.test(x.program)||!integer(x.amount)||Number(x.amount)<1||Number(x.amount)>2100000000000000||!hex.test(x.salt))throw new Error("Invalid field value.");
  const count=Number(x.count), index=Number(x.index), confirmations=Number(x.confirmations);
  if(count<1||count>1000000||index>=count)throw new Error("Invalid tree size.");
  const pending=x.status==="pending"&&x.confirmations==="-1"&&x.pool==="none";
  const simulated=x.mode==="demo"&&x.status==="simulated"&&x.confirmations==="0"&&x.pool==="simulated";
  const verified=x.mode==="testnet"&&x.status==="verified"&&integer(x.confirmations)&&confirmations>0&&["orchard","ironwood"].includes(x.pool);
  if(!pending&&!simulated&&!verified)throw new Error("Inconsistent settlement status.");
  const path=x.path?x.path.split(","):[];
  let n=count,p=index,digest=hash("SA-LEAF-1\n"+a.slice(8,15).join("\n")+"\n"),step=0;
  while(n>1){
    const sibling=path[step++];
    if(!sibling||!hex.test(sibling)||(p%2===0&&p+1===n&&sibling!==digest))throw new Error("Invalid Merkle path.");
    digest=p%2===0?node(digest,sibling):node(sibling,digest);
    p=Math.floor(p/2);n=Math.ceil(n/2);
  }
  if(step!==path.length||digest!==x.root)throw new Error("Merkle root mismatch.");
  return {fields:x,manifest:a.slice(0,6).join("\n")+"\n"};
}
export function verifyDisclosure(proof:string,trustedKey:string){
  try{const {fields,manifest}=inspectDisclosure(proof);return verify(null,Buffer.from(manifest),trustedKey,Buffer.from(fields.signature,"hex"));}catch{return false;}
}
