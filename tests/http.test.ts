import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { buildServer } from "../src/server.ts";
import { Zecd, DEMO_ADDRESS } from "../src/zcash.ts";
const ADDRESS="utest12r53eljnr7kev8ychw3ahzjgm6fwxm7fd8vfay7hn9uylj05x0pxxhze800h9dcgyr8hkc7kz3s2crnrhjcy2p90yfce2vl8mq667zw0";
async function launch(server:any){server.listen(0,"127.0.0.1");await once(server,"listening");return "http://127.0.0.1:"+server.address().port;}
async function call(url:string,path:string,body?:any,token?:string){const r=await fetch(url+path,{method:body===undefined?"GET":"POST",headers:{...(body!==undefined?{"Content-Type":"application/json"}:{}),...(token?{Authorization:"Bearer "+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,data:await r.json()};}
test("complete offline demo via real HTTP: role gates, issuance, redemption, settlement, audit",async()=>{
 const {server,aid}=buildServer({mode:"demo",dbPath:":memory:",operatorToken:"demo-operator",auditorToken:"demo-auditor"});
 const u=await launch(server);
 try{
  const root=await fetch(u);assert.match(await root.text(),/SilentAid/);
  assert.equal((await call(u,"/api/operator")).status,401);
  assert.equal((await call(u,"/api/audit",undefined,"demo-operator")).status,401);
  const p=(await call(u,"/api/programs",{name:"Test",description:"Testing",budget:"1",amount:"0.1"},"demo-operator")).data;
  const issued=await call(u,"/api/issue",{program_id:p.id,eligibility:"student-1"},"demo-operator");assert.equal(issued.status,201);
  const c=await call(u,"/api/claim",{token:issued.data.token,address:DEMO_ADDRESS});assert.equal(c.status,201);
  assert.equal((await call(u,"/api/claim",{token:issued.data.token,address:DEMO_ADDRESS})).status,409);
  assert.equal((await call(u,"/api/receipt",{id:c.data.id,receipt:"fake"})).status,404);
  assert.equal((await call(u,"/api/simulate",{id:c.data.id},"demo-auditor")).status,401);
  assert.equal((await call(u,"/api/verify-payment",{id:c.data.id,txid:"a".repeat(64)},"demo-operator")).status,403);
  assert.equal((await call(u,"/api/simulate",{id:c.data.id},"demo-operator")).data.status,"simulated");
  assert.equal((await call(u,"/api/receipt",{id:c.data.id,receipt:c.data.receipt})).data.status,"simulated");
  assert.equal((await call(u,"/api/receipt/disclosure",{id:c.data.id,receipt:"wrong"})).status,404);
  assert.equal((await call(u,"/api/audit/disclosure",{id:c.data.id},"demo-operator")).status,401);
  const proof=await call(u,"/api/receipt/disclosure",{id:c.data.id,receipt:c.data.receipt});assert.equal(proof.status,200);assert.match(proof.data.proof,/^SA-PROOF-1/);
  const audit=await call(u,"/api/audit",undefined,"demo-auditor");assert.equal(audit.data.chainValid,true);assert.ok(!JSON.stringify(audit.data).includes(DEMO_ADDRESS));
  const cross=await fetch(u+"/api/operator",{headers:{Origin:"https://evil.example",Authorization:"Bearer demo-operator"}});assert.equal(cross.status,403);
 }finally{await new Promise<void>(r=>server.close(()=>r()));aid.db.close();}
});
test("testnet RPC adapter contract via explicit local fake RPC (not a live blockchain)",async()=>{
 let chain="test", private_keys_enabled=false, sync=false, received:any, rawVin:any[]=[],memoOverride:string|null=null, confirmations=2;
 const txid="ca".repeat(32),blockhash="db".repeat(32);
 const calls:string[]=[];
 const mock=createServer(async(req,res)=>{
  const chunks=[];for await(const x of req)chunks.push(x);
  const b=JSON.parse(Buffer.concat(chunks).toString());calls.push(b.method);
  let result;
  if(b.method==="getblockchaininfo")result={chain,blocks:100,headers:100,initialblockdownload:sync};
  if(b.method==="getwalletinfo")result={private_keys_enabled};
  if(b.method==="validateaddress")result={isvalid:true,receiver_types:["orchard"]};
  if(b.method==="listtransactions")result=[{txid,address:ADDRESS,category:"send",amount:-0.1,memoStr:memoOverride??received?.memo,confirmations}];
  if(b.method==="gettransaction")result={txid,blockhash,confirmations,details:[{category:"send",pool:"orchard",address:ADDRESS,amount:-0.1,memoStr:memoOverride??received?.memo,vout:1}]};
  if(b.method==="getrawtransaction")result={txid,blockhash,confirmations,vin:rawVin,vout:[],orchard:{actions:[{}],valueBalanceZat:10000}};
  res.setHeader("Content-Type","application/json");res.end(JSON.stringify({result,error:null,id:b.id}));
 });
 const rpcUrl=await launch(mock), wallet=new Zecd(rpcUrl,"user","mock-password",2);
 const operator="a".repeat(40),auditor="b".repeat(40),{server,aid}=buildServer({mode:"testnet",dbPath:":memory:",operatorToken:operator,auditorToken:auditor,wallet});
 const u=await launch(server);
 try{
  const p=(await call(u,"/api/programs",{name:"Testnet fixture",description:"RPC contract",budget:"1",amount:"0.1"},operator)).data;
  const issue=(await call(u,"/api/issue",{program_id:p.id,eligibility:"test"},operator)).data;
  chain="main";assert.equal((await call(u,"/api/claim",{token:issue.token,address:ADDRESS})).status,503);
  chain="test";private_keys_enabled=true;assert.equal((await call(u,"/api/claim",{token:issue.token,address:ADDRESS})).status,503);
  private_keys_enabled=false;sync=true;assert.equal((await call(u,"/api/claim",{token:issue.token,address:ADDRESS})).status,503);
  sync=false;
  const c=(await call(u,"/api/claim",{token:issue.token,address:ADDRESS})).data;
  received=(await call(u,"/api/payment-request",{id:c.id},operator)).data;
  assert.match(received.uri,/^zcash:utest1/);assert.match(received.qr,/^data:image\/gif;base64,/);
  assert.equal((await call(u,"/api/simulate",{id:c.id},operator)).status,403);
  confirmations=0;assert.equal((await call(u,"/api/verify-payment",{id:c.id,txid},operator)).status,409);
  confirmations=2;rawVin=[{}];assert.equal((await call(u,"/api/verify-payment",{id:c.id,txid},operator)).status,422);
  rawVin=[];memoOverride="wrong";assert.equal((await call(u,"/api/verify-payment",{id:c.id,txid},operator)).status,422);
  memoOverride=null;
  assert.equal((await call(u,"/api/discover-payment",{id:c.id},operator)).data.status,"verified");
  assert.equal((await call(u,"/api/audit/recheck",{id:c.id},auditor)).data.verified,true);
  confirmations=0;assert.equal((await call(u,"/api/audit/recheck",{id:c.id},auditor)).status,409);
  assert.ok(calls.includes("getrawtransaction"));assert.ok(!calls.some(m=>/send|privatekey/i.test(m)));
 }finally{await new Promise<void>(r=>server.close(()=>r()));aid.db.close();await new Promise<void>(r=>mock.close(()=>r()));}
});
