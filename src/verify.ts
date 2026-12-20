import { readFileSync } from "node:fs";
import { verify } from "node:crypto";
import { verifyAudit } from "./core.ts";
import { Zecd } from "./zcash.ts";
async function main(){
  const [, , kind, file, keyFile] = process.argv;
  if(!["audit","proof"].includes(kind)||!file||!keyFile)throw new Error("Usage: node --env-file-if-exists=.env src/verify.ts audit|proof <json> <trusted-public-key.pem>");
  const envelope=JSON.parse(readFileSync(file,"utf8"));
  // The key must be obtained and pinned independently from the issuer.
  const key=readFileSync(keyFile,"utf8");
  if(kind==="audit"){
    if(!verifyAudit(envelope,key))throw new Error("Audit signature or hash chain is invalid.");
    console.log("VALID signed snapshot, hash chain and accounting. Network:",envelope.report.mode);
    console.log("This is not independent evidence of blockchain payouts.");
  }else{
    if(envelope.publicKey!==key||!envelope.proof||envelope.proof.mode!=="testnet"||!verify(null,Buffer.from(JSON.stringify(envelope.proof)),key,Buffer.from(envelope.signature,"base64url")))throw new Error("Private proof signature invalid.");
    const w=new Zecd(process.env.RPC_URL??"",process.env.RPC_USER??"",process.env.RPC_PASSWORD??"",Number(process.env.MIN_CONFIRMATIONS??2));
    const result=await w.verify(envelope.proof.evidence.txid,envelope.proof.expected);
    console.log("Confirmed shielded testnet payout matched:",result.txid,"confirmations:",result.confirmations,"pool:",result.pool);
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
