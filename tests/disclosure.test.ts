import {test} from "node:test";
import assert from "node:assert/strict";
import {Aid} from "../src/core.ts";
import {DEMO_ADDRESS} from "../src/zcash.ts";
import {verifyDisclosure,inspectDisclosure} from "../src/disclosure.ts";
function setup(n=3){
 const a=new Aid(":memory:","demo");
 const p=a.createProgram({name:"Campus",description:"Fictional",budget:"2",amount:".1".replace(/^\./,"0.")});
 const cs=Array.from({length:n},(_,i)=>a.claim(a.issue(p.id,"fake-"+i).token,DEMO_ADDRESS));
 return {a,cs};
}
for(const n of [1,2,3,5,8,17])test("Merkle membership for every leaf in tree of "+n,()=>{
 const {a,cs}=setup(n);
 for(const c of cs){const p=a.disclosure(c.id);assert.ok(verifyDisclosure(p.proof,a.publicKey));assert.equal(inspectDisclosure(p.proof).fields.root,a.audit().report.commitment.root);assert.ok(!p.proof.includes(c.receipt));assert.ok(!p.proof.includes(DEMO_ADDRESS));for(const other of cs.filter(x=>x.id!==c.id))assert.ok(!p.proof.includes(other.id));}
 a.db.close();
});
test("settlement changes commitment but historical proof remains valid",()=>{
 const {a,cs}=setup();const before=a.disclosure(cs[0].id).proof;a.simulate(cs[0].id);const after=a.disclosure(cs[0].id).proof;
 assert.notEqual(inspectDisclosure(before).fields.root,inspectDisclosure(after).fields.root);
 assert.equal(inspectDisclosure(after).fields.status,"simulated");assert.ok(verifyDisclosure(before,a.publicKey));assert.ok(verifyDisclosure(after,a.publicKey));a.db.close();
});
const mutations=[
 ["amount",(s:string)=>s.replace(/amount=\d+/,"amount=999")],
 ["mode",(s:string)=>s.replace("mode=demo","mode=testnet")],
 ["root",(s:string)=>s.replace(/root=[0-9a-f]{64}/,"root="+"0".repeat(64))],
 ["signature",(s:string)=>s.replace(/signature=[0-9a-f]{128}/,"signature="+"0".repeat(128))],
 ["salt",(s:string)=>s.replace(/salt=[0-9a-f]{64}/,"salt="+"0".repeat(64))],
 ["path",(s:string)=>s.replace(/path=.*/,"path="+"0".repeat(64))],
 ["index",(s:string)=>s.replace(/index=\d+/,"index=999")],
 ["extra field",(s:string)=>s+"extra=1\n"],
 ["status",(s:string)=>s.replace("status=pending","status=verified")],
 ["count",(s:string)=>s.replace(/count=\d+/,"count=9")],
 ["issuer",(s:string)=>s.replace(/head=[0-9a-f]{64}/,"head="+"0".repeat(64))]
] as const;
for(const [name,mutate] of mutations)test("reject changed "+name,()=>{const {a,cs}=setup();assert.equal(verifyDisclosure(mutate(a.disclosure(cs[0].id).proof),a.publicKey),false);a.db.close()});
test("wrong trusted key rejected",()=>{const {a,cs}=setup(),b=setup();assert.equal(verifyDisclosure(a.disclosure(cs[0].id).proof,b.a.publicKey),false);a.db.close();b.a.db.close()});
