# SilentAid v0.2 — Confidential grant distribution
**Privacy. Accountability. Dignity.**  
Private student grants with verifiable, shielded Zcash testnet settlement.

**Event:** Zcash Build Weekend Kazakhstan 2026  
**Track:** Payments, Finance & Commerce  
**Stage:** Integrated local application, isolated browser walkthrough, selective disclosure protocol, portable native verifier. Real testnet adapter implemented and contract-tested; live settlement still pending.
**Participant:** Nuray (GitHub: @alf0bank). Developed with substantial ChatGPT AI assistance; see attribution and timing below.
**License:** MIT (proposed; confirm before publishing).  
**Network:** offline simulation by default; explicitly configurable public Zcash testnet. Mainnet is rejected.

## Problem

Receiving emergency financial assistance or a learning grant should not require exposing a student's situation to the public. SilentAid separates eligibility, recipient information, settlement, and audit access. A fund can authorize a grant, a student can redeem it without entering a name, and an authorized auditor can check the distribution without controlling the money.

## What works

- Fund operator creates a program with an exact fixed grant and declared budget.
- Operator checks eligibility externally and issues one expiring Ed25519-signed credential per pseudonymous reference and program.
- Student redeems it once. SQLite transactions reserve the budget atomically, and a private receipt allows status lookup.
- Operator creates a ZIP-321 payment request with a random, private matching memo in testnet mode.
- The fund signs a payout in a **separate** spending wallet. SilentAid uses only the read RPC of a synchronized zecd watch-only wallet, checks testnet, matches the exact outgoing address/amount/memo, detects confirmations, and requires a decoded single-pool Orchard/Ironwood transfer with no transparent inputs or outputs.
- Duplicate transaction use and repeat settlement are rejected. Auditors can recheck verified payouts; a signed, redacted JSON audit and a separate explicit private proof export are available.
- Each claim has a salted SHA-256 Merkle commitment. The recipient or auditor can export a minimal signed inclusion proof, independently verify it through WebCrypto or the C++17/OpenSSL verifier, and detect amount, salt, root and signature modification.
- Audit reconciliation checks grant totals, status, events, issuance and budget limits independently of the signature.
- A bounded watch-only history search discovers candidate payouts by private memo and recipient, then applies full transaction verification. Payment instructions include an offline-generated QR code.
- An offline demonstration exercises the full application flow, reports simulated settlements distinctly, and never broadcasts a transaction.

## Browser demo

Open https://alf0bank.github.io/SilentAid/ for a self-contained offline simulation (no wallet required). It does not perform live settlement.

## Quick start — review without any wallet

Install **Node.js 24 or later** from https://nodejs.org/en/download. No npm dependencies are required.

```sh
npm test
npm start
```

Open **http://127.0.0.1:8080**. Use the seeded fictional programs or create your own.

Click **Try proof studio** for a complete simulated two-grant journey, including replay rejection and four tamper experiments. You can also follow the manual flow:

1. Fund operator → **Issue credential** → select program → enter a made-up stable reference such as `TEST-2026-01`.
2. Generate a credential and click **Try as student**.
3. Redeem using the fictional recipient; save the receipt ID and secret.
4. Click **Open payout queue**, choose Review, then **Simulate settlement**.
5. Switch to Student → Track receipt, then Auditor → Audit dashboard.
6. Export a signed audit. The whole demo is explicitly simulated.

The default server binds only to loopback. Demo role tokens are intentionally public defaults and must not be used for real or public deployment. State persists in `data/demo.sqlite` and is never included in the repository.

## Demonstrate the ZIP-321 feature without a wallet

Run `npm run demo:fixture`. This starts a disposable local HTTP server and mock **read-only wallet** on loopback, makes one fictional reserved claim, and prints a disposable operator token. Open the URL printed in the terminal, select Fund operator, unlock, open Payout queue, choose Review, then Generate payment request. The actual application creates a ZIP-321 URI and QR code locally. The interface permanently labels the wallet fixture; it does not contact Zcash, broadcast a payment, or provide successful transaction evidence. Never send funds to the fixture address. The real adapter is exercised against controlled local responses in the contract tests.

## Real Zcash testnet integration

See [docs/TESTNET.md](docs/TESTNET.md). It uses the zecd Rust wallet daemon, a separate spending wallet, its paired watch-only wallet, and a testnet upstream. The application rejects mainnet, wallets containing spending keys, stale sync, and unsupported evidence.

**Integration status:** HTTP, credential, audit and wallet-response contract tests pass using local fixtures. This environment has no live Zcash wallet or funded testnet connection. No real transaction was executed or verified during this implementation. Do not submit simulation as live blockchain functionality; complete the testnet acceptance checklist first.

## Architecture

```text
Student browser                   Fund operator browser
 signed eligibility + UA          create campaign / issue grant
        |                                   |
        +------------> SilentAid <----------+
                        TypeScript
                   HTTP API + SQLite
         signed credentials / budget reservation
             |                         |
         signed receipt         ZIP-321 URI + private memo
             |                         |
             |                 external TESTNET spending wallet
             |                         |
         evidence verifier <---- zecd watch-only wallet <---- Zcash testnet
             |
       redacted audit / explicit private proof ----> authorized auditor
```

- Node.js 24 runs TypeScript directly using built-in support; browser JS and CSS provide responsive interfaces.
- SQLite stores the program and claim state. Zcash amounts use integer zatoshis rather than floating-point balance accounting.
- Ed25519 credentials and audit signatures use Node's built-in cryptographic library. Eligibility references use keyed HMAC-SHA256; a random receipt secret is hashed at rest.
- zecd, implemented in Rust, handles Zcash wallet cryptography and synchronization. SilentAid does not implement a wallet or zero-knowledge proof system.
- There is no smart contract or on-chain enforcement of eligibility.

## Test and audit commands

```sh
npm run check
npm test
python3 -m unittest discover -s tests -p 'test_*.py'
# Optional cross-language checks (C++17, OpenSSL 3, pkg-config):
make -C verifier
npm run test:all
```

Node tests cover budget, credential tampering, replay, role access, transaction matching, network and watch-only guards, shielded pool checks, signed audit tampering, receipt privacy, and the complete demo/API and mocked testnet contract flows. Python tests cover the optional local testnet spending helper's URI parser.

For an auditor with an independently trusted copy of the issuer public key:
```sh
node src/verify.ts audit silentaid-audit.json trusted-issuer.pem
node --env-file-if-exists=.env src/verify.ts proof silentaid-private-proof.json trusted-issuer.pem
```
The first command verifies the signed local snapshot and hash chain; the second additionally matches the transaction using a configured watch-only testnet wallet. Verification depends on the wallet and chain source. The exported key is not itself an independent trust anchor.

## Privacy & security

See [docs/SECURITY.md](docs/SECURITY.md). Addresses, amounts, and private memos can be viewed by the fund and an authorized full-viewing-key holder. They are absent from the redacted audit when unnecessary (amounts remain for accounting). A private proof deliberately discloses them and must remain confidential. The server can see a recipient address, application metadata, and grant timing; this is not anonymous from the operator. A remote wallet chain provider may observe requests and IP metadata. Zcash provides transaction-layer privacy, not proof of eligibility.

This is a local hackathon prototype, not audited production software. Do not use real money or real student information.

## Sources and technical attribution
- [Participant & AI Builder Guide](https://hackmd.io/@zec/zbwmd)
- [ZIP-321 Payment Request URIs](https://zips.z.cash/zip-0321)
- [ZIP-316 Unified Addresses & Viewing Keys](https://zips.z.cash/zip-0316)
- [zecd documentation](https://zecd.org/)
- [zecd watch-only wallets](https://zecd.org/guide/watch-only.html)
- [zecd history RPC](https://zecd.org/rpc/wallet-history.html)
- [zecd raw transaction RPC](https://zecd.org/rpc/rawtx.html)
- [zecd async FullPrivacy sending](https://zecd.org/rpc/async-operations.html)

The QR generator is vendored unmodified from qrcode-generator 2.0.4 (MIT), with attribution in src/vendor/LICENSE-qrcode.txt. Runtime otherwise uses Node.js standard libraries and an external zecd wallet. C++ verifier requires OpenSSL. No competitor source code is included.

## Existing work & AI assistance

The project was created from scratch on 18 December 2026, before the official weekend opening. The v0.2 selective disclosure protocol, native verifier, browser proof studio, reconciliation, wallet discovery, QR integration, UI and new tests were developed on 20 December during Build Weekend. The reproducible local ZIP-321 fixture and explicit fixture UI labeling were also added during the weekend. The pre-event portion is ordinary application code; it is not presented as weekend-only work. The concept, architecture and initial implementation were developed with substantial ChatGPT AI assistance, including source code, documentation, and tests. At this checkpoint, the participant has discussed the problem and approved the direction; do not attribute AI-generated code to the participant as independently authored. The participant selected the project direction, reviewed its demonstration and approved the presentation style; see docs/TEST_RESULTS.md for actual testing evidence.

## Selective disclosure and portable verifier

See [docs/PROOF_PROTOCOL.md](docs/PROOF_PROTOCOL.md) for the exact wire format, trust boundaries and reproducible CLI. The proof authenticates a record in an issuer-signed snapshot; it does not prove that a payment actually happened or that the issuer has not omitted records. The issuer key must be pinned independently.

- [docs/JUDGE_DEMO.md](docs/JUDGE_DEMO.md) — three-minute walkthrough and what evidence to show.
- [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) — verified results and unsuccessful network attempts.
- Browser-only preview: run `python3 scripts/build_preview.py`, then serve `preview/dist` with an ordinary static web server. Browser state resets on reload; do not use it as a deployed financial app.

## Submission checklist

- [ ] Complete an actual testnet wallet-to-wallet grant and record txid/confirmation evidence safely.
- [ ] Reproduce installation on a fresh machine and manually review the desktop/mobile UI.
- [x] Document participant and AI-assisted contributions; verify registered details and license before submission.
- [ ] Disclose advance work and weekend contributions.
- [ ] Push a reviewable GitHub repository; no `.env`, secrets, wallet files, or personal data.
- [ ] Record at most 3 minutes of demo; do not claim that simulated data is a verified transaction.
- [ ] Obtain exact commit hash (`git rev-parse HEAD`).
- [ ] Post video in https://t.me/zcashkz/595 and complete https://buildz.cash/submit before **20 Dec 2026, 23:59 Kazakhstan time**.

Submitted URL, final commit and video: **not yet submitted**.
