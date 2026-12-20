# SA-PROOF-1: selective disclosure
## Purpose
A verifier should not need to know every student, memo, address or claim to inspect an individual grant. SilentAid constructs salted commitments to redacted claims and signs a Merkle root. This is a conventional membership proof, not a zero-knowledge proof. It proves membership in an issuer-authenticated snapshot, not eligibility or settlement on Zcash independently.

### Algorithms
- Ordered rows: lexical claim UUID order. Unique IDs, one record per claim.
- Leaf salt: HMAC-SHA256 keyed by the database's private id key, over ASCII domain string `SA-SALT-1:<claim UUID>`. Stable within one database; private until a particular proof is disclosed.
- Leaf: SHA-256 of ASCII `SA-LEAF-1\n` followed by canonical fields `claim, program, amount, status, confirmations, pool, salt`, each `key=value\n`.
- Internal node: SHA-256 of `SA-NODE-1\n<left hex>\n<right hex>\n`. Duplicate the last node at any odd-width level. Empty-tree root = SHA-256(`SA-EMPTY-1\n`).
- Signed manifest: first six LF-terminated lines of the proof. Ed25519 signature in lowercase hex. No embedded trusted key: verifier obtains the PEM independently. Proof's index and size determine sibling direction.

### Format
Exactly 16 ASCII LF-terminated lines. Field order fixed, no extra fields:
```
SA-PROOF-1
mode=demo
created=2026-12-20T12:00:00.000Z
head=<event-chain head, hex>
count=<number of leaves>
root=<Merkle root, hex>
signature=<Ed25519 signature, hex>
index=<zero-based leaf index>
claim=<UUID>
program=<UUID>
amount=<integer zatoshis>
status=pending|simulated|verified
confirmations=-1|0|positive integer
pool=none|simulated|orchard|ironwood
salt=<32-byte hex>
path=<comma-separated sibling hashes, empty for one leaf>
```
The above is a format illustration, not an actual proof. Demo permits pending/simulated only. Testnet permits pending/verified only. Pending uses -1 and none. A settled simulated row has 0 confirmations and simulated pool. Verified is reserved for exact wallet evidence accepted by the testnet backend.

### Verify
1. Run `npm start`; click **Try proof studio** and **Save proof** / **Save issuer key**.
2. Install C++17/OpenSSL 3/pkg-config if needed. On macOS with Homebrew use `brew install openssl@3 pkg-config` (and macOS command line developer tools).
3. `make -C verifier`.
4. `./verifier/sa-verify receipt.sa-proof demo-issuer.pem` (use paths to downloaded files). Exit 0 valid; exit 1 invalid.
5. Change the amount by one zatoshi in a copy. Verification fails. Browser and native CLI use independently implemented verification.
6. A real auditor pins the issuer public key separately and retains signed roots. The demo key from the same local app is only a demonstration trust anchor.

### Boundaries
No other claims, recipient address, memo, viewing key, receipt secret or personal identity are in a proof. The proof exposes the selected claim UUID, program UUID, amount, status, confirmation count, pool, time, tree size and root. Multiple proof disclosures can be correlated by claim UUID. A fund can still choose false input or omit claims before signing a snapshot; it controls issuance and eligibility. Proofs are historical, not revocation-aware. The local event hash chain is not anchored on-chain. Independent wallet checks (testnet mode) and retained roots remain necessary. Network metadata and the issuer's own database are not hidden by this protocol.
