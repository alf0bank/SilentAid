import { DatabaseSync } from "node:sqlite";
import { createHash, createHmac, generateKeyPairSync, randomBytes, randomUUID, sign, verify, timingSafeEqual } from "node:crypto";
import { mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import { Problem, toZat, fromZat, demoEvidence, makePaymentURI, DEMO_ADDRESS, testAddress, type Evidence } from "./zcash.ts";
import { paymentQR } from "./qr.ts";
import { buildTree, createDisclosure } from "./disclosure.ts";
export const sha = (x: string) => createHash("sha256").update(x).digest("hex");
export const secret = () => randomBytes(32).toString("base64url");
export const now = () => new Date().toISOString();
export function secureEqual(a: string, b: string) { const aa=Buffer.from(sha(a),'hex'), bb=Buffer.from(sha(b),'hex'); return timingSafeEqual(aa,bb); }
export function str(x: unknown, field: string, max = 160) {
  if (typeof x !== "string" || !x.trim() || x.trim().length > max || /[\u0000-\u001f]/.test(x)) throw new Problem(`Invalid ${field}.`);
  return x.trim();
}
type Mode = "demo" | "testnet";
type Row = Record<string, any>;
export class Aid {
  db: DatabaseSync;
  mode: Mode;
  private privateKey: string;
  public publicKey: string;
  private idKey: string;
  constructor(path: string, mode: Mode) {
    this.mode=mode;
    if (path !== ":memory:") mkdirSync(dirname(path),{recursive:true,mode:0o700});
    this.db = new DatabaseSync(path);
    if (path !== ":memory:") chmodSync(path,0o600);
    this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS config(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS programs(id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL,budget_zat INTEGER NOT NULL CHECK(budget_zat>0),amount_zat INTEGER NOT NULL CHECK(amount_zat>0),created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS grants(id TEXT PRIMARY KEY,program_id TEXT NOT NULL REFERENCES programs(id),eligibility_hash TEXT NOT NULL,expires_at TEXT NOT NULL,used INTEGER NOT NULL DEFAULT 0,UNIQUE(program_id,eligibility_hash));
      CREATE TABLE IF NOT EXISTS claims(id TEXT PRIMARY KEY,grant_id TEXT NOT NULL UNIQUE REFERENCES grants(id),program_id TEXT NOT NULL REFERENCES programs(id),address TEXT NOT NULL,amount_zat INTEGER NOT NULL,receipt_hash TEXT NOT NULL,memo TEXT NOT NULL UNIQUE,status TEXT NOT NULL,created_at TEXT NOT NULL,txid TEXT UNIQUE,evidence TEXT);
      CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,at TEXT NOT NULL,kind TEXT NOT NULL,program_id TEXT NOT NULL,ref TEXT NOT NULL,amount_zat INTEGER NOT NULL,prev TEXT NOT NULL,hash TEXT NOT NULL UNIQUE);`);
    const configured=this.get("SELECT value FROM config WHERE key='mode'")?.value;
    if(configured && configured!==mode) throw new Error("Database belongs to a different network mode.");
    this.db.prepare("INSERT OR IGNORE INTO config VALUES('mode',?)").run(mode);
    if(!this.get("SELECT value FROM config WHERE key='private_key'")) {
      const {privateKey,publicKey}=generateKeyPairSync("ed25519");
      this.atomic(()=>{
        this.db.prepare("INSERT INTO config VALUES(?,?)").run("private_key",privateKey.export({type:"pkcs8",format:"pem"}).toString());
        this.db.prepare("INSERT INTO config VALUES(?,?)").run("public_key",publicKey.export({type:"spki",format:"pem"}).toString());
        this.db.prepare("INSERT INTO config VALUES(?,?)").run("id_key",secret());
      });
    }
    this.privateKey=this.get("SELECT value FROM config WHERE key='private_key'")!.value;
    this.publicKey=this.get("SELECT value FROM config WHERE key='public_key'")!.value;
    this.idKey=this.get("SELECT value FROM config WHERE key='id_key'")!.value;
  }
  get(sql:string,...p:any[]): Row|undefined { return this.db.prepare(sql).get(...p) as Row|undefined; }
  all(sql:string,...p:any[]): Row[] {return this.db.prepare(sql).all(...p) as Row[];}
  atomic<T>(f:()=>T):T {this.db.exec("BEGIN IMMEDIATE");try{const r=f();this.db.exec("COMMIT");return r;}catch(e){this.db.exec("ROLLBACK");throw e;}}
  log(kind:string,program:string,ref:string,amount=0) {
    const prev=this.get("SELECT hash FROM events ORDER BY seq DESC LIMIT 1")?.hash ?? "0".repeat(64);
    const at=now(); const hash=sha(JSON.stringify([at,kind,program,ref,amount,prev]));
    this.db.prepare("INSERT INTO events(at,kind,program_id,ref,amount_zat,prev,hash) VALUES(?,?,?,?,?,?,?)").run(at,kind,program,ref,amount,prev,hash);
  }
  createProgram(input:Row) {
    const name=str(input.name,"program name",80), description=str(input.description,"description",240);
    const budget=toZat(input.budget), amount=toZat(input.amount);
    if(amount>budget) throw new Problem("Grant amount exceeds program budget.");
    const id=randomUUID();
    this.atomic(()=>{
      this.db.prepare("INSERT INTO programs VALUES(?,?,?,?,?,?)").run(id,name,description,budget,amount,now());
      this.log("program.created",id,id,budget);
    });return this.program(id);
  }
  program(id:string) {
    const p=this.get("SELECT * FROM programs WHERE id=?",id);if(!p)throw new Problem("Program not found.",404);
    return p;
  }
  programs(){
    return this.all(`SELECT p.*, COALESCE((SELECT SUM(amount_zat) FROM claims c WHERE c.program_id=p.id),0) AS reserved_zat,
      COALESCE((SELECT SUM(amount_zat) FROM claims c WHERE c.program_id=p.id AND c.status IN ('verified','simulated')),0) AS settled_zat,
      (SELECT COUNT(*) FROM claims c WHERE c.program_id=p.id) AS claims,
      (SELECT COUNT(*) FROM grants g WHERE g.program_id=p.id) AS issued
      FROM programs p ORDER BY created_at DESC,id`);
  }
  issue(program_id:string,eligibility:unknown) {
    const p=this.program(program_id);
    const ref=str(eligibility,"eligibility reference",120).normalize("NFKC").toLowerCase();
    const digest=createHmac("sha256",this.idKey).update(JSON.stringify([program_id,ref])).digest("hex");
    const id=randomUUID(), expires_at=new Date(Date.now()+7*86400000).toISOString();
    const payload={v:1,mode:this.mode,id,program_id,amount_zat:p.amount_zat,expires_at};
    const raw=Buffer.from(JSON.stringify(payload)).toString("base64url");
    const token=raw+"."+sign(null,Buffer.from(raw),this.privateKey).toString("base64url");
    this.atomic(()=>{
      if(this.get("SELECT id FROM grants WHERE program_id=? AND eligibility_hash=?",program_id,digest)) throw new Problem("This eligibility reference already has a grant in this program.",409);
      this.db.prepare("INSERT INTO grants(id,program_id,eligibility_hash,expires_at) VALUES(?,?,?,?)").run(id,program_id,digest,expires_at);
      this.log("grant.issued",program_id,id,p.amount_zat);
    });
    return {token,expires_at,program:p.name,amount_zat:p.amount_zat};
  }
  inspect(token:string):Row {
    if(typeof token!=="string" || token.length>2048 || !/^[\w-]+\.[\w-]+$/.test(token)) throw new Problem("Malformed eligibility credential.");
    const [raw,sig]=token.split(".");
    if(!verify(null,Buffer.from(raw),this.publicKey,Buffer.from(sig,"base64url")))throw new Problem("Invalid credential signature.",403);
    let p;try{p=JSON.parse(Buffer.from(raw,"base64url").toString());}catch{throw new Problem("Invalid credential.");}
    if(p.v!==1 || p.mode!==this.mode || typeof p.id!=="string" || !Number.isFinite(Date.parse(p.expires_at)) || Date.parse(p.expires_at)<=Date.now())throw new Problem("Credential expired or incompatible.",403);
    return p;
  }
  claim(token:string,address:string) {
    const p=this.inspect(token);
    if(this.mode==="demo" ? address!==DEMO_ADDRESS : !testAddress(address)) throw new Problem("Invalid recipient address for the selected mode.");
    const id=randomUUID(), receipt=secret(), memo="SA1:"+randomBytes(24).toString("base64url");
    return this.atomic(()=>{
      const g=this.get("SELECT * FROM grants WHERE id=?",p.id);
      if(!g || g.program_id!==p.program_id || g.expires_at!==p.expires_at)throw new Problem("Unknown grant.",403);
      if(g.used)throw new Problem("This credential was already redeemed.",409);
      const program=this.program(g.program_id);
      if(p.amount_zat!==program.amount_zat)throw new Problem("Credential amount mismatch.",403);
      const reserved=this.get("SELECT COALESCE(SUM(amount_zat),0) AS n FROM claims WHERE program_id=?",program.id)!.n;
      if(reserved+program.amount_zat>program.budget_zat)throw new Problem("Program budget is fully reserved.",409);
      this.db.prepare("INSERT INTO claims(id,grant_id,program_id,address,amount_zat,receipt_hash,memo,status,created_at) VALUES(?,?,?,?,?,?,?,'pending',?)").run(id,g.id,program.id,address,program.amount_zat,sha(receipt),memo,now());
      this.db.prepare("UPDATE grants SET used=1 WHERE id=?").run(g.id);
      this.log("claim.reserved",program.id,id,program.amount_zat);
      return {id,receipt,status:"pending",amount_zat:program.amount_zat,program:program.name};
    });
  }
  claimRow(id:string):Row {
    const c=this.get("SELECT * FROM claims WHERE id=?",id);if(!c)throw new Problem("Claim not found.",404);return c;
  }
  claimStatus(id:string,receipt:string){
    const c=this.get("SELECT * FROM claims WHERE id=?",id);
    if(!c || typeof receipt!=="string" || !secureEqual(c.receipt_hash,sha(receipt)))throw new Problem("Invalid receipt.",404);
    return {id:c.id,status:c.status,amount_zat:c.amount_zat,program:this.program(c.program_id).name,mode:this.mode,confirmations:c.evidence?JSON.parse(c.evidence).confirmations:null,txid:c.txid};
  }
  claims() {return this.all("SELECT c.id,c.program_id,p.name AS program,c.address,c.amount_zat,c.memo,c.status,c.created_at,c.txid,c.evidence FROM claims c JOIN programs p ON p.id=c.program_id ORDER BY c.created_at DESC");}
  request(id:string){
    const c=this.claimRow(id);
    if(c.status!=="pending")throw new Problem("Claim has already been settled.",409);
    const uri=this.mode==="testnet"?makePaymentURI(c.address,c.amount_zat,c.memo):null;
    return {id,address:c.address,amount:fromZat(c.amount_zat),memo:c.memo,uri,qr:uri?paymentQR(uri):null,mode:this.mode};
  }
  settle(id:string,evidence:Evidence) {
    return this.atomic(()=>{
      const c=this.claimRow(id);
      if(c.status!=="pending")throw new Problem("Claim already settled.",409);
      if(evidence.mode!==this.mode)throw new Problem("Evidence network mismatch.",422);
      if(this.get("SELECT id FROM claims WHERE txid=?",evidence.txid))throw new Problem("Transaction already assigned to another claim.",409);
      const status=this.mode==="testnet"?"verified":"simulated";
      this.db.prepare("UPDATE claims SET status=?,txid=?,evidence=? WHERE id=?").run(status,evidence.txid,JSON.stringify(evidence),id);
      this.log("payment."+status,c.program_id,id,c.amount_zat);
      return {id,status,evidence};
    });
  }
  simulate(id:string){if(this.mode!=="demo")throw new Problem("Simulation is disabled on testnet.",403);return this.settle(id,demoEvidence(id));}
  privateProof(id:string) {
    const c=this.claimRow(id);
    if(this.mode!=="testnet" || c.status!=="verified" || !c.evidence) throw new Problem("No verified testnet payout for this claim.",409);
    const proof={v:1,mode:"testnet",id:c.id,program_id:c.program_id,expected:{address:c.address,amount_zat:c.amount_zat,memo:c.memo},evidence:JSON.parse(c.evidence),created_at:now()};
    return {proof,publicKey:this.publicKey,signature:sign(null,Buffer.from(JSON.stringify(proof)),this.privateKey).toString("base64url")};
  }
  redactedRecords(){
    return this.all("SELECT id,program_id,amount_zat,status,evidence FROM claims ORDER BY id").map(c=>({id:c.id,program_id:c.program_id,amount_zat:c.amount_zat,status:c.status,confirmations:c.evidence?JSON.parse(c.evidence).confirmations:null,pool:c.evidence?JSON.parse(c.evidence).pool:null}));
  }
  disclosure(id:string){
    this.claimRow(id);
    const head=this.get("SELECT hash FROM events ORDER BY seq DESC LIMIT 1")?.hash??"0".repeat(64);
    return {proof:createDisclosure(this.redactedRecords(),this.idKey,this.privateKey,this.mode,head,id),publicKey:this.publicKey};
  }
  audit(){
    const events=this.all("SELECT * FROM events ORDER BY seq");
    const programs=this.programs().map(p=>({id:p.id,name:p.name,budget_zat:p.budget_zat,amount_zat:p.amount_zat,reserved_zat:p.reserved_zat,settled_zat:p.settled_zat,claims:p.claims,issued:p.issued}));
    const records=this.redactedRecords();
    const commitment={algorithm:"SA-MERKLE-1",root:buildTree(records,this.idKey).root,count:records.length};
    const report={v:1,mode:this.mode,created_at:now(),programs,records,events,commitment,head:events.at(-1)?.hash??"0".repeat(64)};
    const payload=JSON.stringify(report);
    return {report,publicKey:this.publicKey,signature:sign(null,Buffer.from(payload),this.privateKey).toString("base64url"),chainValid:checkChain(events),accountingValid:checkAccounting(report)};
  }
}
export function checkChain(events:Row[]) {
  let prev="0".repeat(64),seq=0;
  for(const e of events){if(e.seq!==++seq || e.prev!==prev || sha(JSON.stringify([e.at,e.kind,e.program_id,e.ref,e.amount_zat,e.prev]))!==e.hash)return false;prev=e.hash;}
  return true;
}
// Independently reconcile signed aggregate balances with redacted claims and events.
export function checkAccounting(report:Row){
  try{
    if(!["demo","testnet"].includes(report.mode)||!Array.isArray(report.programs)||!Array.isArray(report.records)||!Array.isArray(report.events))return false;
    const ps=new Map<string,Row>(),cs=new Map<string,Row>(),issued=new Map<string,Set<string>>(),created=new Set<string>(),reserved=new Set<string>(),paid=new Set<string>();
    const sums=new Map<string,{reserved:bigint;settled:bigint;claims:number}>();
    for(const p of report.programs){
      if(typeof p.id!=="string"||ps.has(p.id)||!Number.isSafeInteger(p.budget_zat)||!Number.isSafeInteger(p.amount_zat)||p.amount_zat<1||p.budget_zat<p.amount_zat||!Number.isSafeInteger(p.reserved_zat)||!Number.isSafeInteger(p.settled_zat)||!Number.isSafeInteger(p.claims)||!Number.isSafeInteger(p.issued))return false;
      ps.set(p.id,p);issued.set(p.id,new Set());sums.set(p.id,{reserved:0n,settled:0n,claims:0});
    }
    for(const c of report.records){
      const p=ps.get(c.program_id),sum=sums.get(c.program_id);
      if(!p||!sum||typeof c.id!=="string"||cs.has(c.id)||c.amount_zat!==p.amount_zat)return false;
      if(c.status!=="pending"&&c.status!==(report.mode==="demo"?"simulated":"verified"))return false;
      if(c.status==="pending"?(c.confirmations!==null||c.pool!==null):report.mode==="demo"?(c.confirmations!==0||c.pool!=="simulated"):(!Number.isSafeInteger(c.confirmations)||c.confirmations<1||!["orchard","ironwood"].includes(c.pool)))return false;
      cs.set(c.id,c);sum.reserved+=BigInt(c.amount_zat);sum.claims++;
      if(c.status!=="pending")sum.settled+=BigInt(c.amount_zat);
    }
    for(const e of report.events){
      const p=ps.get(e.program_id);if(!p)return false;
      if(e.kind==="program.created"){
        if(created.has(p.id)||e.ref!==p.id||e.amount_zat!==p.budget_zat)return false;created.add(p.id);
      }else if(!created.has(p.id)||e.amount_zat!==p.amount_zat)return false;
      else if(e.kind==="grant.issued"){
        const set=issued.get(p.id)!;if(set.has(e.ref))return false;set.add(e.ref);
      }else{
        const c=cs.get(e.ref);if(!c||c.program_id!==p.id)return false;
        if(e.kind==="claim.reserved"){if(reserved.has(c.id))return false;reserved.add(c.id);}
        else if(e.kind==="payment."+c.status&&c.status!=="pending"){if(!reserved.has(c.id)||paid.has(c.id))return false;paid.add(c.id);}
        else return false;
      }
    }
    for(const [id,p] of ps){
      const s=sums.get(id)!;
      if(!created.has(id)||s.reserved!==BigInt(p.reserved_zat)||s.settled!==BigInt(p.settled_zat)||s.reserved>BigInt(p.budget_zat)||s.claims!==p.claims||issued.get(id)!.size!==p.issued||p.issued<p.claims)return false;
    }
    return reserved.size===cs.size&&[...cs.values()].every(c=>c.status==="pending"?!paid.has(c.id):paid.has(c.id));
  }catch{return false;}
}
export function verifyAudit(x:Row,trustedKey?:string) {
  try {const r=x.report;return (!trustedKey||trustedKey===x.publicKey) && verify(null,Buffer.from(JSON.stringify(r)),x.publicKey,Buffer.from(x.signature,"base64url")) && checkChain(r.events) && checkAccounting(r) && r.head===(r.events.at(-1)?.hash??"0".repeat(64));}catch{return false;}
}
export function seedDemo(a:Aid){
  if(a.mode!=="demo" || a.programs().length)return;
  a.createProgram({name:"Student Emergency Fund",description:"Illustrative grants for unexpected student expenses.",budget:"1.2",amount:"0.05"});
  a.createProgram({name:"Learning Access Grant",description:"Illustrative support for learning resources and connectivity.",budget:"0.8",amount:"0.025"});
}
