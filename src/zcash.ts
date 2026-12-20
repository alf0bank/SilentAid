import { createHash } from "node:crypto";

export class Problem extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
export const MAX_ZAT = 21_000_000 * 100_000_000;
export const DEMO_ADDRESS = "DEMO-RECIPIENT-01";
export function toZat(value: unknown): number {
  const s = String(value);
  if (!/^\d{1,8}(\.\d{1,8})?$/.test(s)) throw new Problem("Enter a positive amount with at most 8 decimal places.");
  const [whole, fraction = ""] = s.split(".");
  const n = Number(BigInt(whole) * 100000000n + BigInt(fraction.padEnd(8, "0")));
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_ZAT) throw new Problem("Amount outside the allowed range.");
  return n;
}
export function fromZat(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_ZAT) throw new Problem("Invalid amount in zatoshis.");
  return (BigInt(n) / 100000000n).toString() + "." + (BigInt(n) % 100000000n).toString().padStart(8,"0");
}
export function testAddress(address: string): boolean {
  return /^utest1[023456789acdefghjklmnpqrstuvwxyz]{40,500}$/.test(address);
}
export function makePaymentURI(address: string, amount: number, memo: string): string {
  if (!testAddress(address)) throw new Problem("Expected a testnet Unified Address.");
  const bytes = Buffer.from(memo, "utf8");
  if (bytes.length > 512 || !bytes.length) throw new Problem("Invalid shielded memo.");
  return `zcash:${address}?amount=${fromZat(amount)}&memo=${bytes.toString("base64url")}`;
}
export type Expected = { address: string; amount_zat: number; memo: string };
export type Evidence = { txid: string; confirmations: number; pool: string; output: number; mode: "testnet" | "demo"; blockhash?: string };
export function verifyHistory(tx: any, txid: string, expected: Expected, min = 2): Evidence {
  if (!tx || tx.txid !== txid || !Array.isArray(tx.details)) throw new Problem("Wallet did not return this transaction.", 422);
  if (!Number.isSafeInteger(tx.confirmations) || tx.confirmations < min || !/^[0-9a-f]{64}$/i.test(tx.blockhash ?? "")) throw new Problem(`Waiting for at least ${min} confirmations in a known block.`, 409);
  if (Array.isArray(tx.walletconflicts) && tx.walletconflicts.length) throw new Problem("Transaction is conflicted.", 422);
  // Reject any externally visible outgoing output; a grant must use shielded settlement.
  if (tx.details.some((d: any) => d.category === "send" && d.pool === "transparent")) throw new Problem("Transaction contains a transparent outgoing payment.", 422);
  const matches = tx.details.filter((d: any) => {
    let zat: number;
    const scaled = Math.abs(d.amount) * 100000000;
    zat = Math.round(scaled);
    if (!Number.isSafeInteger(zat) || Math.abs(scaled-zat)>0.00001 || zat<1 || zat>MAX_ZAT) return false;
    const memoHex = Buffer.from(expected.memo, "utf8").toString("hex");
    const memoMatches = typeof d.memoStr === "string" ? d.memoStr === expected.memo :
      typeof d.memo === "string" && new RegExp("^" + memoHex + "(?:00)*$", "i").test(d.memo);
    return d.category === "send" && !d.abandoned && typeof d.amount === "number" && d.amount < 0 &&
      ["orchard","ironwood"].includes(d.pool) && d.address === expected.address &&
      zat === expected.amount_zat && memoMatches && Number.isSafeInteger(d.vout) && d.vout >= 0;
  });
  if (matches.length !== 1) throw new Problem("No unique matching shielded payout: check recipient, amount and memo.", 422);
  const d = matches[0];
  return { txid, confirmations: tx.confirmations, pool: d.pool, output: d.vout, mode: "testnet", blockhash: tx.blockhash };
}
export function verifyFullyShielded(raw: any, evidence: Evidence, minimum: number) {
  if (!raw || raw.txid !== evidence.txid || raw.blockhash !== evidence.blockhash || !Number.isSafeInteger(raw.confirmations) || raw.confirmations < minimum) throw new Problem("Raw transaction does not match confirmed wallet history.",422);
  if (!Array.isArray(raw.vin) || !Array.isArray(raw.vout) || raw.vin.length || raw.vout.length) throw new Problem("Fully shielded settlement required: transparent inputs or outputs are not allowed.",422);
  // Only single-pool Orchard/Ironwood payments are accepted: crossing a shielded
  // pool boundary can expose value even when no transparent receivers are used.
  const arrays=[raw.vShieldedSpend,raw.vShieldedOutput,raw.orchard?.actions,raw.ironwood?.actions];
  if (arrays.some(a=>a!==undefined&&!Array.isArray(a))) throw new Problem("Unsupported decoded shielded bundle.",422);
  if ((raw.vjoinsplit?.length??0)>0 || (raw.vShieldedSpend?.length??0)>0 || (raw.vShieldedOutput?.length??0)>0) throw new Problem("Legacy or cross-pool settlement is not accepted.",422);
  const active=["orchard","ironwood"].filter(pool=>Array.isArray(raw[pool]?.actions)&&raw[pool].actions.length>0);
  if (active.length!==1 || active[0]!==evidence.pool || !Number.isSafeInteger(raw[active[0]].valueBalanceZat) || raw[active[0]].valueBalanceZat<0) throw new Problem("Expected a decoded single-pool shielded transaction.",422);
  for(const pool of ["orchard","ironwood"]) if(pool!==active[0] && raw[pool]?.valueBalanceZat!==undefined && raw[pool].valueBalanceZat!==0) throw new Problem("Cross-pool balances are not accepted.",422);
  if (raw.valueBalanceZat!==undefined&&raw.valueBalanceZat!==0) throw new Problem("Cross-pool Sapling value is not accepted.",422);

}
export function discoverCandidate(entries:unknown,expected:Expected):string {
  if(!Array.isArray(entries)||entries.length>200)throw new Problem("Unexpected recent history response.",503);
  const memoHex=Buffer.from(expected.memo,"utf8").toString("hex");
  const candidates=new Set<string>();
  for(const e of entries){
    if(!e||e.category!=="send"||e.abandoned===true||e.address!==expected.address)continue;
    const matches=typeof e.memoStr==="string"?e.memoStr===expected.memo:typeof e.memo==="string"&&new RegExp("^"+memoHex+"(?:00)*$","i").test(e.memo);
    if(matches&&typeof e.txid==="string"&&/^[a-f0-9]{64}$/.test(e.txid))candidates.add(e.txid);
  }
  if(!candidates.size)throw new Problem("No matching payout in the newest 200 wallet entries. Wait for sync or enter its transaction ID; do not pay again automatically.",409);
  if(candidates.size!==1)throw new Problem("Multiple payouts match this memo. Investigate possible duplicate payments manually.",409);
  return [...candidates][0];
}
export class Zecd {
  private url: string;
  private auth: string;
  minimum: number;
  constructor(url: string, user: string, password: string, minimum = 2) {
    const parsed = new URL(url);
    if (!["http:","https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hash || parsed.search) throw new Error("Invalid wallet RPC URL.");
    if (parsed.protocol === "http:" && !["localhost","127.0.0.1","[::1]"].includes(parsed.hostname)) throw new Error("Plain HTTP RPC must be loopback.");
    if (!user || !password) throw new Error("RPC credentials required.");
    this.url = url;
    this.auth = "Basic " + Buffer.from(user + ":" + password).toString("base64");
    if (!Number.isInteger(minimum) || minimum < 1 || minimum > 100) throw new Error("MIN_CONFIRMATIONS must be 1–100");
    this.minimum = minimum;
  }
  async rpc(method: string, params: unknown[] = []): Promise<any> {
    if (!["getblockchaininfo","getwalletinfo","validateaddress","gettransaction","getrawtransaction","listtransactions"].includes(method)) throw new Error("Forbidden RPC method.");
    try {
      const res = await fetch(this.url, {method:"POST", redirect:"error", headers:{"Content-Type":"text/plain", Authorization:this.auth}, body:JSON.stringify({jsonrpc:"1.0",id:"silentaid",method,params}), signal:AbortSignal.timeout(8000)});
      const data = await res.json();
      if (data.error) throw new Problem("Wallet RPC could not read the requested data. Check synchronization and transaction ID.", 503);
      if (!res.ok || !Object.hasOwn(data,"result")) throw new Error("Invalid RPC response.");
      return data.result;
    } catch (e) { if (e instanceof Problem) throw e; throw new Problem("Wallet RPC unavailable. No transaction has been verified.", 503); }
  }
  async health() {
    const [chain, wallet] = await Promise.all([this.rpc("getblockchaininfo"),this.rpc("getwalletinfo")]);
    if (chain?.chain !== "test") throw new Problem("Only public Zcash testnet is allowed.", 503);
    if (wallet?.private_keys_enabled !== false) throw new Problem("Connect a watch-only wallet, never a spending wallet.", 503);
    if (chain.initialblockdownload !== false || !Number.isSafeInteger(chain.blocks) || chain.blocks <= 0 || !Number.isSafeInteger(chain.headers) || chain.headers < chain.blocks || chain.headers - chain.blocks > 2) throw new Problem("Watch-only wallet is not fully synchronized.", 503);
    return {connected:true, network:"testnet", watchOnly:true, height:chain.blocks, minimum:this.minimum};
  }
  async validate(address: string) {
    if (!testAddress(address)) throw new Problem("Use a lowercase Orchard-only testnet Unified Address.");
    await this.health();
    const result = await this.rpc("validateaddress",[address]);
    if (result?.isvalid !== true || !Array.isArray(result.receiver_types) || result.receiver_types.length !== 1 || result.receiver_types[0] !== "orchard") throw new Problem("Use a valid Orchard-only Unified Address (no transparent or extra receivers).");
  }
  async discover(expected:Expected) {
    await this.health();
    // Bounded recent-history search, not a claim that an absent payment cannot exist.
    const entries=await this.rpc("listtransactions",["*",200,0,true]);
    const txid=discoverCandidate(entries,expected);
    return this.verify(txid,expected);
  }
  async verify(txid: string, expected: Expected) {
    if (!/^[a-f0-9]{64}$/.test(txid)) throw new Problem("Enter a 64-character transaction ID.");
    await this.health();
    const [history, raw] = await Promise.all([this.rpc("gettransaction",[txid,true]),this.rpc("getrawtransaction",[txid,1])]);
    const evidence=verifyHistory(history,txid,expected,this.minimum);
    verifyFullyShielded(raw,evidence,this.minimum);
    return evidence;
  }
}
export function demoEvidence(id: string): Evidence {
  return {txid:createHash("sha256").update("SILENTAID-SIMULATION:" + id).digest("hex"),confirmations:0,pool:"simulated",output:0,mode:"demo"};
}
