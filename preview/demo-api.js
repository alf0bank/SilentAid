// Isolated browser-only prototype preview. Not the Node backend or a Zcash wallet.
const enc=new TextEncoder();
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
const un64=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
const hash=async s=>hex(await crypto.subtle.digest("SHA-256",enc.encode(s)));
const rand=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const now=()=>new Date().toISOString();
const address="DEMO-RECIPIENT-01";
const id=()=>crypto.randomUUID();
const keyPromise=crypto.subtle.generateKey({name:"Ed25519"},true,["sign","verify"]);
const hmacPromise=crypto.subtle.generateKey({name:"HMAC",hash:"SHA-256"},false,["sign"]);
const sign=async text=>b64(await crypto.subtle.sign({name:"Ed25519"},(await keyPromise).privateKey,enc.encode(text)));
const valid=async(text,sig)=>crypto.subtle.verify({name:"Ed25519"},(await keyPromise).publicKey,un64(sig),enc.encode(text));
const programs=[],grants=[],claims=[],events=[];
function fail(message){throw Error(message);}
function str(x,name,max=160){if(typeof x!=="string"||!x.trim()||x.trim().length>max)fail("Invalid "+name+".");return x.trim();}
function zat(v){const s=String(v);if(!/^\d{1,8}(\.\d{1,8})?$/.test(s))fail("Enter a positive amount with at most 8 decimals.");const [a,b=""]=s.split(".");const n=Number(BigInt(a)*100000000n+BigInt(b.padEnd(8,"0")));if(!n||n>2100000000000000)fail("Amount outside allowed range.");return n;}
async function log(kind,program_id,ref,amount_zat=0){const at=now(),prev=events.at(-1)?.hash||"0".repeat(64);const h=await hash(JSON.stringify([at,kind,program_id,ref,amount_zat,prev]));events.push({seq:events.length+1,at,kind,program_id,ref,amount_zat,prev,hash:h});}
async function create(b){const p={id:id(),name:str(b.name,"program name",80),description:str(b.description,"description",240),budget_zat:zat(b.budget),amount_zat:zat(b.amount),created_at:now()};if(p.amount_zat>p.budget_zat)fail("Grant exceeds program budget.");programs.unshift(p);await log("program.created",p.id,p.id,p.budget_zat);return p;}
function getP(id){return programs.find(p=>p.id===id)||fail("Program not found.");}
function getC(id){return claims.find(c=>c.id===id)||fail("Claim not found.");}
function summaries(){return programs.map(p=>({...p,reserved_zat:claims.filter(c=>c.program_id===p.id).reduce((s,c)=>s+c.amount_zat,0),settled_zat:claims.filter(c=>c.program_id===p.id&&c.status==="simulated").reduce((s,c)=>s+c.amount_zat,0),claims:claims.filter(c=>c.program_id===p.id).length,issued:grants.filter(g=>g.program_id===p.id).length}));}
async function issue(b){const p=getP(b.program_id),ref=str(b.eligibility,"eligibility reference",120).normalize("NFKC").toLowerCase();const fingerprint=hex(await crypto.subtle.sign("HMAC",await hmacPromise,enc.encode(p.id+"\0"+ref)));if(grants.some(g=>g.program_id===p.id&&g.fp===fingerprint))fail("This reference already has a grant.");const g={v:1,id:id(),program_id:p.id,amount_zat:p.amount_zat,expires_at:new Date(Date.now()+7*86400000).toISOString()};const raw=b64(enc.encode(JSON.stringify(g)));const token=raw+"."+await sign(raw);grants.push({...g,fp:fingerprint,used:false});await log("grant.issued",p.id,g.id,p.amount_zat);return {token,expires_at:g.expires_at,program:p.name,amount_zat:p.amount_zat};}
async function claim(b){const token=str(b.token,"credential",2048);const [raw,sig,extra]=token.split(".");if(!raw||!sig||extra||!/^[\w-]+\.[\w-]+$/.test(token))fail("Malformed credential.");let data;try{if(!await valid(raw,sig))fail("Invalid credential signature.");data=JSON.parse(new TextDecoder().decode(un64(raw)));}catch{fail("Invalid credential signature.");}const g=grants.find(g=>g.id===data.id);if(!g||g.used)fail("This credential was already redeemed or is unknown.");if(Date.parse(g.expires_at)<=Date.now())fail("Credential expired.");if(b.address!==address)fail("Use the fictional demo recipient.");const p=getP(g.program_id),reserved=claims.filter(c=>c.program_id===p.id).reduce((s,c)=>s+c.amount_zat,0);if(reserved+p.amount_zat>p.budget_zat)fail("Program budget is fully reserved.");const receipt=rand();g.used=true;const c={id:id(),grant_id:g.id,program_id:p.id,program:p.name,address,amount_zat:p.amount_zat,memo:"SA1:"+rand().slice(0,32),status:"pending",created_at:now(),txid:null,evidence:null,receipt_hash:await hash(receipt)};claims.unshift(c);await log("claim.reserved",p.id,c.id,c.amount_zat);return {id:c.id,receipt,status:c.status,amount_zat:p.amount_zat,program:p.name};}
async function simulate(b){const c=getC(b.id);if(c.status!=="pending")fail("Claim has already been settled.");c.status="simulated";c.txid=await hash("BROWSER-SIMULATION:"+c.id);c.evidence={mode:"demo",confirmations:0,pool:"simulated",txid:c.txid};await log("payment.simulated",c.program_id,c.id,c.amount_zat);return {id:c.id,status:c.status,evidence:c.evidence};}
async function receipt(b){const c=getC(b.id);if(c.receipt_hash!==await hash(str(b.receipt,"receipt",100)))fail("Invalid receipt.");return {id:c.id,program:c.program,status:c.status,amount_zat:c.amount_zat,mode:"demo",confirmations:c.evidence?0:null,txid:c.txid};}
async function publicPem(){
 const bytes=new Uint8Array(await crypto.subtle.exportKey("spki",(await keyPromise).publicKey));
 return "-----BEGIN PUBLIC KEY-----\n"+btoa(String.fromCharCode(...bytes)).match(/.{1,64}/g).join("\n")+"\n-----END PUBLIC KEY-----\n";
}
const redacted=()=>claims.map(c=>({id:c.id,program_id:c.program_id,amount_zat:c.amount_zat,status:c.status,confirmations:c.evidence?0:null,pool:c.evidence?"simulated":null})).sort((a,b)=>a.id.localeCompare(b.id));
async function tree(){
 const records=redacted(),leaves=[];
 for(const r of records){
  const salt=hex(await crypto.subtle.sign("HMAC",await hmacPromise,enc.encode("SA-SALT-1:"+r.id)));
  leaves.push(["claim="+r.id,"program="+r.program_id,"amount="+r.amount_zat,"status="+r.status,"confirmations="+(r.confirmations??-1),"pool="+(r.pool??"none"),"salt="+salt].join("\n")+"\n");
 }
 const levels=[await Promise.all(leaves.map(l=>hash("SA-LEAF-1\n"+l)))];
 while(levels.at(-1).length>1){const p=levels.at(-1),next=[];for(let i=0;i<p.length;i+=2)next.push(await hash("SA-NODE-1\n"+p[i]+"\n"+(p[i+1]??p[i])+"\n"));levels.push(next);}
 return {records,leaves,levels,root:levels.at(-1)[0]??await hash("SA-EMPTY-1\n")};
}
async function disclosure(id){
 const t=await tree(),index=t.records.findIndex(r=>r.id===id);
 if(index<0)fail("Claim not found.");
 const manifest=["SA-PROOF-1","mode=demo","created="+now(),"head="+(events.at(-1)?.hash??"0".repeat(64)),"count="+t.records.length,"root="+t.root].join("\n")+"\n";
 const sig=hex(await crypto.subtle.sign("Ed25519",(await keyPromise).privateKey,enc.encode(manifest)));
 let p=index;const siblings=[];for(const level of t.levels.slice(0,-1)){siblings.push(level[p^1]??level[p]);p=Math.floor(p/2);}
 return {proof:manifest+"signature="+sig+"\nindex="+index+"\n"+t.leaves[index]+"path="+siblings.join(",")+"\n",publicKey:await publicPem()};
}
async function audit(){let prev="0".repeat(64),chainValid=true;for(const e of events){if(e.prev!==prev||e.hash!==await hash(JSON.stringify([e.at,e.kind,e.program_id,e.ref,e.amount_zat,e.prev])))chainValid=false;prev=e.hash;}const report={v:1,mode:"demo",created_at:now(),programs:summaries(),records:redacted(),events:[...events],commitment:{algorithm:"SA-MERKLE-1",root:(await tree()).root,count:claims.length},head:prev};const key=await keyPromise;return {report,algorithm:"Ed25519 browser preview only",publicKey:await publicPem(),signature:await sign(JSON.stringify(report)),chainValid};}
const ready=(async()=>{await create({name:"Learning Access Grant",description:"Illustrative support for learning resources and connectivity.",budget:"0.8",amount:"0.025"});await create({name:"Student Emergency Fund",description:"Illustrative grants for unexpected student expenses.",budget:"1.2",amount:"0.05"});})();
let queue=Promise.resolve();
export async function demoApi(path,body,role){
 await ready;
 const run=async()=>{
  if(path==="config")return {mode:"demo",demoAddress:address,minimum:0};
  if(path==="health")return {mode:"demo",connected:false,notice:"Browser simulation"};
  if(["operator","programs","issue","simulate"].includes(path)&&role!=="operator")fail("Operator access required.");
  if(path==="audit"&&role!=="auditor")fail("Auditor access required.");
  if(path==="operator")return {programs:summaries(),claims:claims.map(({receipt_hash,...c})=>({...c}))};
  if(path==="programs")return create(body);
  if(path==="issue")return issue(body);
  if(path==="claim")return claim(body);
  if(path==="receipt")return receipt(body);
  if(path==="receipt/disclosure"){await receipt(body);return disclosure(body.id);}
  if(path==="audit/disclosure"){if(role!=="auditor")fail("Auditor access required.");return disclosure(body.id);}
  if(path==="simulate")return simulate(body);
  if(path==="audit")return audit();
  fail("This action is unavailable in the browser demo.");
 };
 const result=queue.then(run);queue=result.catch(()=>{});return result;
}
