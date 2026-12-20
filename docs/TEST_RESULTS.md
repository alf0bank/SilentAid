# Validation evidence — 20 December 2026
- Node.js v24.24.0, C++17 g++ 14.2.0, OpenSSL 3.5.10.
- 88 Node tests (including independent native-verifier cross-language test compiled and run), 6 Python tests. Total: 94 tests. Without a compiled C++ verifier one Node test is marked skipped.
- Real local HTTP API: role and replay gates, disclosure authorization, budget, proof, signed audit.
- Zcash RPC contract tests use an explicit local mock (not an actual blockchain). Discovery, raw transaction evidence, receiver restrictions and confirmation guards checked.
- Browser-only UI verified through managed Chrome preview: guided demo created two fictional grants, repeat claim blocked, both simulated payouts recorded, signature and Merkle path verified. All four tamper actions rejected. Auditor dashboard showed same commitment; individual selective proof opened.
- Independent C++ and browser WebCrypto verifiers agree with backend proof format. Tests exercise trees of sizes 1, 2, 3, 5, 8 and 17, malformed paths, modified amounts, wrong key, altered signature/roots, state transition and historical proofs.
- Real network attempt: installed experimental @zcashlabs/zcash.js 2.0.1 in a temporary evaluation directory, not shipped or added as a project dependency. Native gRPC queries to testnet.zec.rocks:443 and testnet.lwd.zfnd.org:443 failed. Explicit gRPC-Web transport failed with protocol mismatch/unsupported revision. No test funds obtained, no wallet funded, and no live transaction broadcast. Do not represent test fixtures or demo hashes as network evidence.
- Published private browser walkthrough is separate from the full local server. Public deployment requires owner authentication; the browser preview was checked, not the authenticated production session. Mobile responsive CSS is present but no real iPhone testing was performed.

- Reproducible ZIP-321 fixture: `npm run demo:fixture` exposes the real request/QR generator to the UI, with a visible local-wallet-fixture label and no network payment.
