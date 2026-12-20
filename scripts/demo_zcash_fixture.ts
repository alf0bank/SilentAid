// Disposable loopback-only fixture. This runs the real ZIP-321/QR code, not a blockchain.
import { createServer } from "node:http";
import { once } from "node:events";
import { buildServer } from "../src/server.ts";
import { Zecd } from "../src/zcash.ts";

// The same fixture address used in tests/http.test.ts. Do not send funds to it.
const ADDRESS="utest12r53eljnr7kev8ychw3ahzjgm6fwxm7fd8vfay7hn9uylj05x0pxxhze800h9dcgyr8hkc7kz3s2crnrhjcy2p90yfce2vl8mq667zw0";
const mock=createServer(async(req,res)=>{
  const chunks=[];for await(const c of req)chunks.push(c);
  const b=JSON.parse(Buffer.concat(chunks).toString());
  const results:Record<string,unknown>={
    getblockchaininfo:{chain:"test",blocks:100,headers:100,initialblockdownload:false},
    getwalletinfo:{private_keys_enabled:false},
    validateaddress:{isvalid:true,receiver_types:["orchard"]},
    listtransactions:[]
  };
  res.setHeader("Content-Type","application/json");
  res.end(JSON.stringify({result:results[b.method]??null,error:Object.hasOwn(results,b.method)?null:{message:"Fixture: no transaction evidence"},id:b.id}));
});
mock.listen(0,"127.0.0.1");await once(mock,"listening");
const rpcAddress=mock.address();
if(!rpcAddress||typeof rpcAddress==="string")throw Error("Fixture could not start.");
const wallet=new Zecd("http://127.0.0.1:"+rpcAddress.port,"fixture","fixture-only-password",2);
const token="a".repeat(40);
const {server,aid}=buildServer({mode:"testnet",fixture:true,dbPath:":memory:",operatorToken:token,auditorToken:"b".repeat(40),wallet});
const port=Number(process.env.FIXTURE_PORT??8101);server.listen(port,"127.0.0.1");await once(server,"listening");
const url="http://127.0.0.1:"+port;
async function call(path:string,body:unknown){
  const r=await fetch(url+"/api/"+path,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
  if(!r.ok)throw Error(await r.text());return r.json();
}
const program=await call("programs",{name:"Fixture grant",description:"Local fixture, no real funds",budget:"0.5",amount:"0.05"});
const issued=await call("issue",{program_id:program.id,eligibility:"FICTIONAL-2026-01"});
await call("claim",{address:ADDRESS,token:issued.token});
console.log("LOCAL FIXTURE ONLY — no blockchain or real payment.");
console.log("Open",url,"→ Fund operator → unlock with this disposable fixture token:");
console.log(token);
console.log("Payout queue → Review → Generate payment request. Never pay this fixture address.");
const close=()=>{server.close(()=>{aid.db.close();mock.close(()=>process.exit(0));});};
process.on("SIGINT",close);process.on("SIGTERM",close);
