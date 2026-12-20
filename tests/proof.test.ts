import { test } from "node:test";
import assert from "node:assert/strict";
import { verify } from "node:crypto";
import { Aid } from "../src/core.ts";
const ADDRESS="utest12r53eljnr7kev8ychw3ahzjgm6fwxm7fd8vfay7hn9uylj05x0pxxhze800h9dcgyr8hkc7kz3s2crnrhjcy2p90yfce2vl8mq667zw0";
test("private proof only exports a signed testnet record, while redacted audit omits exact evidence",()=>{
 const aid=new Aid(":memory:","testnet");
 const p=aid.createProgram({name:"Program",description:"Test",budget:"1",amount:"0.1"});
 const c=aid.claim(aid.issue(p!.id,"eligibility").token,ADDRESS);
 assert.throws(()=>aid.privateProof(c.id),/No verified/);
 const txid="ab".repeat(32);
 aid.settle(c.id,{txid,confirmations:2,pool:"orchard",output:0,mode:"testnet",blockhash:"cd".repeat(32)});
 const privateProof=aid.privateProof(c.id);
 assert.equal(privateProof.proof.expected.address,ADDRESS);
 assert.equal(privateProof.proof.evidence.txid,txid);
 assert.ok(verify(null,Buffer.from(JSON.stringify(privateProof.proof)),aid.publicKey,Buffer.from(privateProof.signature,"base64url")));
 const snapshot=JSON.stringify(aid.audit());
 assert.ok(!snapshot.includes(ADDRESS));assert.ok(!snapshot.includes(txid));assert.ok(!snapshot.includes("SA1:"));
});
