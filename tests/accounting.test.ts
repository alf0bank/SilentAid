import {test} from "node:test";
import assert from "node:assert/strict";
import {Aid,checkAccounting} from "../src/core.ts";
import {DEMO_ADDRESS} from "../src/zcash.ts";
function snapshot(){
 const a=new Aid(":memory:","demo"),p=a.createProgram({name:"Student fund",description:"test",budget:"1",amount:"0.1"});
 const c=a.claim(a.issue(p.id,"A").token,DEMO_ADDRESS);a.simulate(c.id);a.claim(a.issue(p.id,"B").token,DEMO_ADDRESS);a.issue(p.id,"C");
 const report=a.audit().report;a.db.close();return report;
}
test("independent accounting reconciliation passes",()=>assert.ok(checkAccounting(snapshot())));
for(const [name,change] of [
 ["inflated budget",r=>r.programs[0].budget_zat++],
 ["wrong reserved",r=>r.programs[0].reserved_zat++],
 ["wrong paid total",r=>r.programs[0].settled_zat++],
 ["wrong issue count",r=>r.programs[0].issued++],
 ["duplicate claim",r=>r.records.push(r.records[0])],
 ["wrong program",r=>r.records[0].program_id="different"],
 ["missing settlement",r=>r.events=r.events.filter(e=>e.kind!=="payment.simulated")],
 ["false testnet",r=>r.mode="testnet"],
 ["bad confirmations",r=>r.records.find(c=>c.status==="simulated").confirmations=9],
 ["omitted issuance",r=>r.events=r.events.filter(e=>e.kind!=="grant.issued")]
] as [string,(r:any)=>void][])test("reconciliation rejects "+name,()=>{const r=snapshot();change(r);assert.equal(checkAccounting(r),false)});
