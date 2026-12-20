import {test} from "node:test";
import assert from "node:assert/strict";
import {Aid} from "../src/core.ts";
import {DEMO_ADDRESS} from "../src/zcash.ts";
import {verifyDisclosure as browserVerify} from "../public/proof.js";
import {demoApi} from "../preview/demo-api.js";
import {verifyDisclosure} from "../src/disclosure.ts";
import {existsSync,mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
test("browser WebCrypto verifies backend proofs and rejects four altered fields",async()=>{
 const a=new Aid(":memory:","demo"),p=a.createProgram({name:"Demo",description:"Sample",budget:"1",amount:"0.05"});
 const c=a.claim(a.issue(p.id,"fake").token,DEMO_ADDRESS);a.simulate(c.id);
 a.claim(a.issue(p.id,"fake2").token,DEMO_ADDRESS);
 const {proof,publicKey}=a.disclosure(c.id);
 assert.ok((await browserVerify(proof,publicKey)).valid);
 for(const field of ["amount","root","signature","salt"]){const altered=proof.replace(new RegExp("("+field+"=)([a-f0-9])"),(_,a,b)=>a+(b==="0"?"1":"0"));assert.equal((await browserVerify(altered,publicKey)).valid,false);}
 a.db.close();
});
test("browser-only preview emits compatible signed disclosure",async()=>{
 const p=await demoApi("programs",{name:"Fiction",description:"Test",budget:"1",amount:"0.05"},"operator");
 const x=await demoApi("issue",{program_id:p.id,eligibility:"fake"},"operator");
 const c=await demoApi("claim",{token:x.token,address:DEMO_ADDRESS});
 await assert.rejects(demoApi("claim",{token:x.token,address:DEMO_ADDRESS}),/already/);
 await demoApi("simulate",{id:c.id},"operator");
 await assert.rejects(demoApi("receipt/disclosure",{id:c.id,receipt:"bad"}),/Invalid/);
 const d=await demoApi("receipt/disclosure",{id:c.id,receipt:c.receipt});
 assert.ok(verifyDisclosure(d.proof,d.publicKey));
 assert.ok((await browserVerify(d.proof,d.publicKey)).valid);
});
test("native C++ verifier agrees for valid and modified proof", {skip:!existsSync("verifier/sa-verify")},()=>{
 const dir=mkdtempSync(join(tmpdir(),"sa-verify-"));
 const key=join(dir,"issuer.pem"),receipt=join(dir,"receipt.sa-proof");
 const a=new Aid(":memory:","demo");
 try{
  const p=a.createProgram({name:"Demo",description:"Sample",budget:"1",amount:"0.05"});
  const cs=Array.from({length:5},(_,i)=>a.claim(a.issue(p.id,"fake"+i).token,DEMO_ADDRESS));
  writeFileSync(key,a.publicKey);
  for(const c of cs){a.simulate(c.id);const {proof}=a.disclosure(c.id);
   writeFileSync(receipt,proof);assert.equal(spawnSync("verifier/sa-verify",[receipt,key],{encoding:"utf8"}).status,0);
   for(const f of ["amount","root","signature","index","count","salt"]){const modified=proof.replace(new RegExp("("+f+"=)([a-f0-9])"),(_,a,b)=>a+(b==="0"?"1":"0"));if(modified===proof)continue;writeFileSync(receipt,modified);assert.equal(spawnSync("verifier/sa-verify",[receipt,key]).status,1,f);}
  }
 }finally{a.db.close();rmSync(dir,{force:true,recursive:true});}
});
