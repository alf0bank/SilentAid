#!/usr/bin/env python3
"""Optional local testnet spender helper; never used by the SilentAid server.
Uses zecd's FullPrivacy policy. Deliberately requires an explicit user confirmation.
"""
import base64
import getpass
import hashlib
import json
import os
import re
import sys
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlsplit, parse_qsl
from urllib.request import Request, ProxyHandler, build_opener

def parse_uri(uri):
    u = urlsplit(uri)
    if u.scheme != "zcash" or u.netloc or u.fragment or not re.fullmatch(r"utest1[023456789acdefghjklmnpqrstuvwxyz]{40,500}", u.path):
        raise ValueError("Expected Orchard-only testnet payment URI.")
    pairs = parse_qsl(u.query, strict_parsing=True)
    if len(pairs) != 2 or set(k for k, _ in pairs) != {"amount", "memo"}:
        raise ValueError("Expected exactly one amount and memo.")
    q = dict(pairs)
    if not re.fullmatch(r"\d{1,8}(\.\d{1,8})?", q["amount"]):
        raise ValueError("Invalid amount.")
    amount = Decimal(q["amount"])
    if not 0 < amount <= Decimal("10"):
        raise ValueError("This demo helper permits at most 10 TAZ per payout.")
    if not re.fullmatch(r"[A-Za-z0-9_-]+", q["memo"]):
        raise ValueError("Invalid base64url memo.")
    memo = base64.urlsafe_b64decode(q["memo"] + "=" * (-len(q["memo"]) % 4))
    if not re.fullmatch(rb"SA1:[A-Za-z0-9_-]{32}", memo):
        raise ValueError("Unexpected SilentAid memo format.")
    return u.path, amount, memo

def main():
    url = input("Separate testnet spending-wallet RPC URL [http://127.0.0.1:18233/]: ").strip() or "http://127.0.0.1:18233/"
    parsed=urlsplit(url)
    if parsed.scheme != "http" or parsed.hostname not in {"127.0.0.1", "localhost", "::1"} or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("Spending-wallet RPC must be local and must not contain credentials.")
    user = input("RPC username: ").strip()
    password = getpass.getpass("RPC password: ")
    auth = base64.b64encode((user+":"+password).encode()).decode()
    opener = build_opener(ProxyHandler({}))
    def rpc(method, params=None):
        data=json.dumps({"jsonrpc":"1.0","id":"silentaid-spender","method":method,"params":params or []}).encode()
        with opener.open(Request(url, data=data, headers={"Authorization":"Basic "+auth,"Content-Type":"text/plain"}),timeout=15) as response:
            result=json.load(response)
        if result.get("error"):
            raise RuntimeError("Wallet rejected the RPC request; inspect its private local log.")
        return result["result"]
    chain=rpc("getblockchaininfo")
    wallet=rpc("getwalletinfo")
    if chain.get("chain")!="test" or chain.get("initialblockdownload") is not False or wallet.get("private_keys_enabled") is not True:
        raise ValueError("Only a fully synced TESTNET spending wallet is allowed.")
    existing = input("Existing operation ID to check (or Enter to prepare a new payout): ").strip()
    if existing:
        if not re.fullmatch(r"opid-[0-9a-f-]{36}",existing):
            raise ValueError("Invalid operation ID.")
        results=rpc("z_getoperationstatus",[[existing]])
        if not results:
            print("No operation found. Check wallet history; never retry automatically.")
        else:
            for entry in results:
                print("Status:",entry.get("status"))
                if entry.get("status")=="success":
                    print("Transaction ID:",entry.get("result",{}).get("txid"))
        return
    address,amount,memo=parse_uri(input("Paste SilentAid ZIP-321 URI: ").strip())
    info=rpc("validateaddress",[address])
    if info.get("isvalid") is not True or info.get("receiver_types")!=["orchard"]:
        raise ValueError("Recipient is not an Orchard-only testnet Unified Address.")
    key=hashlib.sha256(memo).hexdigest()
    base=Path.home()/".silentaid-testnet-attempts";base.mkdir(mode=0o700,exist_ok=True)
    attempt=base/(key+".json")
    if attempt.exists():
        raise ValueError("A payout attempt already exists for this memo. Inspect wallet history and do not send again.")
    print("TESTNET ONLY. No real ZEC. Recipient:",address)
    print("Amount:",str(amount),"TAZ + wallet-calculated network fee.")
    print("Policy: FullPrivacy · ANY_ORCHARD · one shielded output.")
    if input("Type SEND TESTNET to submit (otherwise cancel): ")!="SEND TESTNET":
        print("Cancelled. No transaction requested.");return
    # Journal before the send because even a lost RPC response may mean it was broadcast.
    with os.fdopen(os.open(attempt,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w") as f:
        json.dump({"status":"attempted"},f)
    opid=rpc("z_sendmany",["ANY_ORCHARD",[{"address":address,"amount":float(amount),"memo":memo.hex()}],None,None,"FullPrivacy"])
    with open(attempt,"w") as f: json.dump({"status":"submitted","opid":opid},f)
    print("Operation ID:",opid)
    print("Re-run this helper and enter the operation ID to obtain its txid. Never retry an uncertain attempt.")

if __name__=="__main__":
    try:
        main()
    except Exception as exc:
        print("Stopped:",exc,file=sys.stderr)
        print("If a submission may have occurred, inspect the wallet before taking further action.",file=sys.stderr)
        sys.exit(1)
