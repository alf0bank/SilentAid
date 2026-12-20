import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Aid, secureEqual, seedDemo, str } from "./core.ts";
import { Problem, Zecd, DEMO_ADDRESS } from "./zcash.ts";

const root=fileURLToPath(new URL("../public/",import.meta.url));
type Options={mode:"demo"|"testnet";dbPath:string;operatorToken:string;auditorToken:string;wallet?:Zecd;fixture?:boolean};
function respond(res:ServerResponse,status:number,body:unknown){
  res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});res.end(JSON.stringify(body));
}
async function json(req:IncomingMessage){
  if(!(req.headers["content-type"]??"").startsWith("application/json"))throw new Problem("Expected JSON request.",415);
  let size=0;const chunks:Buffer[]=[];
  for await(const chunk of req){size+=chunk.length;if(size>8192)throw new Problem("Request body is too large.",413);chunks.push(chunk);}
  let result;try{result=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{throw new Problem("Invalid JSON.");}
  if(!result || typeof result!=="object" || Array.isArray(result))throw new Problem("Expected a JSON object.");return result;
}
export function buildServer(options:Options){
  const {mode,dbPath,operatorToken,auditorToken,wallet}=options;
  if(!operatorToken||!auditorToken||operatorToken===auditorToken)throw new Error("Distinct operator and auditor tokens are required.");
  if(mode==="testnet"&&(!wallet||operatorToken.length<32||auditorToken.length<32))throw new Error("Testnet requires a watch-only wallet configuration and distinct 32+ character access tokens.");
  const aid=new Aid(dbPath,mode);seedDemo(aid);
  const requireRole=(req:IncomingMessage,role:"operator"|"auditor")=>{
    const token=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]??"";
    if(!secureEqual(token,role==="operator"?operatorToken:auditorToken))throw new Problem("Access denied. Enter the correct role token.",401);
  };
  const staticFiles:Record<string,string>={"/":"index.html","/style.css":"style.css","/app.js":"app.js","/icon.svg":"icon.svg","/proof.js":"proof.js"};
  const mime:Record<string,string>={"index.html":"text/html; charset=utf-8","style.css":"text/css; charset=utf-8","app.js":"text/javascript; charset=utf-8","proof.js":"text/javascript; charset=utf-8","icon.svg":"image/svg+xml"};
  const attempts=new Map<string,{since:number;count:number}>();
  function limit(req:IncomingMessage){
    const ip=req.socket.remoteAddress??"local";
    const now=Date.now();
    for(const [k,v] of attempts)if(now-v.since>60000)attempts.delete(k);
    const a=attempts.get(ip)??{since:now,count:0};a.count++;attempts.set(ip,a);
    if(a.count>120)throw new Problem("Too many requests. Try again in a minute.",429);
  }
  const server=createServer(async(req,res)=>{
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("X-Frame-Options","DENY");
    res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try{
      const u=new URL(req.url??"/","http://localhost");const path=u.pathname;const method=req.method;
      if(req.headers.origin && req.headers.origin!==`http://${req.headers.host}` && req.headers.origin!==`https://${req.headers.host}`)throw new Problem("Cross-origin requests are blocked.",403);
      if(method==="GET"&&Object.hasOwn(staticFiles,path)){
        const file=staticFiles[path];res.writeHead(200,{"Content-Type":mime[file],"Cache-Control":"no-store"});res.end(await readFile(root+file));return;
      }
      if(!path.startsWith("/api/"))throw new Problem("Not found.",404);
      limit(req);
      const get=method==="GET", post=method==="POST";
      if(get&&path==="/api/config")return respond(res,200,{mode,demoAddress:mode==="demo"?DEMO_ADDRESS:null,minimum:wallet?.minimum??0,...(options.fixture?{fixture:true}:{})});
      if(get&&path==="/api/health"){
        if(mode==="demo")return respond(res,200,{mode,connected:false,notice:"Offline simulation; no blockchain traffic."});
        try{return respond(res,200,{mode,...await wallet!.health()});}catch(e){return respond(res,200,{mode,connected:false,notice:e instanceof Problem?e.message:"Wallet unavailable."});}
      }
      if(get&&path==="/api/operator"){requireRole(req,"operator");return respond(res,200,{programs:aid.programs(),claims:aid.claims()});}
      if(post&&path==="/api/programs"){requireRole(req,"operator");return respond(res,201,aid.createProgram(await json(req)));}
      if(post&&path==="/api/issue"){requireRole(req,"operator");const b=await json(req);return respond(res,201,aid.issue(str(b.program_id,"program ID"),b.eligibility));}
      if(post&&path==="/api/claim"){
        const b=await json(req);const address=str(b.address,"recipient address",600);const token=str(b.token,"credential",2048);
        aid.inspect(token);if(mode==="testnet")await wallet!.validate(address);
        return respond(res,201,aid.claim(token,address));
      }
      if(post&&path==="/api/receipt"){
        const b=await json(req);return respond(res,200,aid.claimStatus(str(b.id,"claim ID"),str(b.receipt,"receipt",100)));
      }
      if(post&&path==="/api/receipt/disclosure"){
        const b=await json(req);const id=str(b.id,"claim ID");
        aid.claimStatus(id,str(b.receipt,"receipt",100));return respond(res,200,aid.disclosure(id));
      }
      if(post&&path==="/api/audit/disclosure"){
        requireRole(req,"auditor");const b=await json(req);return respond(res,200,aid.disclosure(str(b.id,"claim ID")));
      }
      if(post&&path==="/api/payment-request"){requireRole(req,"operator");const b=await json(req);return respond(res,200,aid.request(str(b.id,"claim ID")));}
      if(post&&path==="/api/simulate"){requireRole(req,"operator");const b=await json(req);return respond(res,200,aid.simulate(str(b.id,"claim ID")));}
      if(post&&path==="/api/discover-payment"){
        requireRole(req,"operator");if(mode!=="testnet")throw new Problem("Wallet discovery unavailable in simulation mode.",403);
        const b=await json(req),id=str(b.id,"claim ID"),c=aid.claimRow(id);
        if(c.status!=="pending")throw new Problem("Claim already settled.",409);
        const proof=await wallet!.discover({address:c.address,amount_zat:c.amount_zat,memo:c.memo});
        return respond(res,200,aid.settle(id,proof));
      }
      if(post&&path==="/api/verify-payment"){
        requireRole(req,"operator");if(mode!=="testnet")throw new Problem("Testnet verification unavailable in simulation mode.",403);
        const b=await json(req);const id=str(b.id,"claim ID"),txid=str(b.txid,"transaction ID",64).toLowerCase();
        const c=aid.claimRow(id);if(c.status!=="pending")throw new Problem("Claim already settled.",409);
        const proof=await wallet!.verify(txid,{address:c.address,amount_zat:c.amount_zat,memo:c.memo});
        return respond(res,200,aid.settle(id,proof));
      }
      if(get&&path==="/api/audit"){requireRole(req,"auditor");return respond(res,200,aid.audit());}
      if(post&&path==="/api/audit/private-proof"){requireRole(req,"auditor");const b=await json(req);return respond(res,200,aid.privateProof(str(b.id,"claim ID")));}
      if(post&&path==="/api/audit/recheck"){
        requireRole(req,"auditor");if(mode!=="testnet")throw new Problem("Live recheck is only available on testnet.",403);
        const b=await json(req);const c=aid.claimRow(str(b.id,"claim ID"));
        if(c.status!=="verified"||!c.txid)throw new Problem("No previously verified payout to recheck.",409);
        const evidence=await wallet!.verify(c.txid,{address:c.address,amount_zat:c.amount_zat,memo:c.memo});
        return respond(res,200,{id:c.id,verified:true,confirmations:evidence.confirmations,pool:evidence.pool});
      }
      throw new Problem("Unknown endpoint.",404);
    }catch(e){
      if(!res.headersSent){const err=e instanceof Problem?e:new Problem("Internal error. No successful operation was recorded.",500);respond(res,err.status,{error:err.message});}
      else res.end();
      if(!(e instanceof Problem))console.error("Internal request error:",e instanceof Error?e.name:"unknown");
    }
  });
  server.requestTimeout=20000;server.headersTimeout=10000;
  return {server,aid};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const mode=process.env.MODE??"demo";
  if(mode!=="demo"&&mode!=="testnet")throw new Error("MODE must be demo or testnet.");
  const op=process.env.OPERATOR_TOKEN??(mode==="demo"?"demo-operator":"");
  const au=process.env.AUDITOR_TOKEN??(mode==="demo"?"demo-auditor":"");
  const wallet=mode==="testnet"?new Zecd(process.env.RPC_URL??"",process.env.RPC_USER??"",process.env.RPC_PASSWORD??"",Number(process.env.MIN_CONFIRMATIONS??2)):undefined;
  const port=Number(process.env.PORT??8080);
  const {server,aid}=buildServer({mode,dbPath:process.env.DB_PATH??`data/${mode}.sqlite`,operatorToken:op,auditorToken:au,wallet});
  server.listen(port,"127.0.0.1",()=>console.log(`SilentAid • ${mode.toUpperCase()} • http://127.0.0.1:${port}`));
  const close=()=>server.close(()=>{aid.db.close();process.exit(0);});
  process.on("SIGINT",close);process.on("SIGTERM",close);
}
