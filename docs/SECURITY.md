# Threat model

| Claim | Enforcement / trust boundary |
|---|---|
| Only a verified eligible student receives a token | Fund issuer verifies eligibility off-chain; issuer can make mistakes or create multiple references. A token is a bearer credential, transferable if leaked. |
| Single-use and duplicate prevention | Ed25519 signature, program-specific HMAC reference uniqueness, one redemption per credential, SQLite atomic budget reservations. These controls are off-chain and rely on the database. |
| No public recipient list | No personal name/email fields, no public claim-list API. Operator can see the recipient address and grant; local logs and fund records may correlate recipients. |
| Payment verification | Only synchronized public testnet watch-only RPC accepted. Transaction history must match the memo, amount and address; decoded raw transaction must have no transparent inputs/outputs and exactly one supported shielded pool. RPC/chain-source integrity is a trust assumption; this is not an independent consensus verifier. |
| No authority to move funds | App does not call payment RPC or store Zcash spending keys. A dedicated watch-only wallet must actually have no spending keys. A remote RPC may be dishonest, so isolate wallets. |
| Audit | Signed hash-linked event trail; anyone with a separately trusted issuer key can detect modifications to a previously signed snapshot. Not on-chain anchored; local operator can regenerate a new history and sign it. Auditor can independently recheck an explicitly exported proof using a paired watch-only wallet. |
| Private audit | Default export includes amounts, program IDs, random reference IDs, timestamps, statuses, pool and confirmations. These are still metadata, potentially linkable. Exact recipient/address/memo/txid are excluded; explicit private proof contains them. Keep confidential. |
| Reorganizations | Verification checks at time of settlement. Auditor manual recheck can report failure after reorg or loss of sync; no automatic re-payment or reversal. |
| Direct wallet payment | Separate payment confirmation is human-controlled. App rejects duplicate accounting, but cannot stop a person from sending funds outside the app or paying twice manually. Optional helper journals attempts; not a production idempotency guarantee. |

## Local prototype limitations
- Local-only HTTP, no production TLS, single shared operator and auditor access tokens, RAM-only browser role access. None of this is sufficient for public hosting or real users. Use separate browsers for roles.
- Local SQLite entries including the issuer signing key, recipient addresses and receipt hashes are not encrypted at rest. File mode is restrictive; OS administrators can read them. Backups and secure key management would be required for production.
- No automated identity verification, database breach mitigation, role/account recovery, appeal process, credential revocation, cancellation of pending reservations, or real fiat settlement.
- Program budget is an accounting declaration, not proof of sufficient wallet balance. Network fees are external.
- Testnet adapter is contract-tested, not executed against a real running wallet. Unknown RPC schema variants fail closed; confirm the installed release against a real transaction.
- Scope: one transaction per grant, one program payout per reference, one known fund wallet. Not production-audited. No mainnet usage.

## v0.2 — selective disclosure and budget reconciliation
See PROOF_PROTOCOL.md. Signed Merkle inclusion is an off-chain claim authentication mechanism, not a chain proof, zero-knowledge proof, anonymity guarantee, or proof of complete ledger. Salts inhibit guessing undisclosed leaves from low-entropy values. Issuer can correlate rows and can create dishonest snapshots. The C++ verifier and WebCrypto implementation use trusted PEM keys obtained out of band. Audit verifies arithmetic and event/record consistency but cannot establish that omitted events do not exist. Watch-only scan searches only the latest 200 entries: "not found" is never permission to retry sending. Multiple candidate transfers fail closed; actual blockchain evidence must still pass the full checks. QR is created locally with a pinned MIT-licensed library; never accept an arbitrary payment URI without checking amount, memo, receiver and testnet in the signing wallet.
