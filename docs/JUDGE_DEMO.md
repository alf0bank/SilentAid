# Judge walkthrough — 2:40 to 3:00
Do not claim live blockchain evidence unless the live acceptance test in TESTNET.md was actually completed. In the current build no testnet transaction was executed.

## Recording (English)
**0:00–0:20 / Why**: "Students who need financial help should not have to put their identity or circumstances in a public ledger. SilentAid is a privacy-oriented grant distribution prototype for Zcash. It separates eligibility, payments, and auditing."

**0:20–0:50 / Operator**: Show the live local dashboard. Create or use a fictional program. Explain fixed grant amount and budget. Issue a single-use Ed25519-signed credential to a fictional reference.

**0:50–1:15 / Student**: Open Student, redeem, then show the receipt. Try the same credential twice; second claim is rejected. In demo mode use Simulate settlement (say this explicitly).

**1:15–1:55 / Auditor**: Open audit dashboard → Selective proof. Demonstrate proof contains only one claim and no address/memo. Click four Tamper lab actions; the browser rejects modified copies.

**1:55–2:20 / Independent verification**: Download the proof and the issuer PEM. Show terminal:
```sh
make -C verifier
./verifier/sa-verify ~/Downloads/receipt.sa-proof ~/Downloads/demo-issuer.pem
```
This proves signed snapshot membership, not live payment. If time is short, use Try proof studio to prepare the two sample claims.

**2:20–2:40 / Zcash integration**: "The testnet backend generates ZIP-321 requests, including QR, and provides a watch-only wallet search. It accepts only matching, confirmed, fully shielded single-pool payments. These wallet checks passed contract tests with a local mock; a real network payout is not yet verified."

**2:40–2:55 / Close**: "A grant is more than a transfer: private eligibility, one claim per credential, bounded funds, and a selectively disclosed audit receipt. SilentAid is open-source and reproducible."

Use a real testnet wallet and txid in place of the simulation section only if the transaction was genuinely verified. Record at most 3 minutes. Make the source repository public if you have confirmed license and removed all secrets. Fill in your actual contribution, not an invented one.
