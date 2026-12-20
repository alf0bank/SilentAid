# Real Zcash testnet acceptance

This checklist must be executed on a network-enabled machine. The code was validated with fixture RPC responses only. Do not put real value, real student data, wallet seed phrases or full viewing keys in this repository, chat, or video.

## A. Obtain a compatible wallet

Use a current release of zecd (0.8.2 or newer; check its documentation and verify the current stable release). zcashd is at end of life. Installing zecd requires Rust and a supported machine; try official [quickstart](https://zecd.org/quickstart.html) and [backend documentation](https://zecd.org/configuration.html). Example installation on macOS, if Rust/cargo is already installed:

```sh
cargo install zecd --locked
zecd --version
```

The Zcash Foundation announced a public lightwalletd-compatible testnet endpoint at `https://testnet.lwd.zfnd.org:443` in December 2026. Check availability and compatibility before initializing wallets:

```sh
zecd --testnet --server https://testnet.lwd.zfnd.org:443 chain-info
```

If unavailable or unsupported, follow the zecd docs to configure a current testnet Zebra node and local RPC. Do not remove the `--testnet` switch. Public lightwalletd is a trusted source of chain data and sees connection metadata. A local Zebra backend is preferable for independent validation but takes time and storage to synchronize.

## B. Create isolated wallets

Create a new, disposable testnet **fund spending wallet** and a new testnet **student recipient wallet**. Obtain test funds (TAZ, no real-world value) through an event-listed faucet: https://fauzec.com/ or https://faucet.testnet.valargroup.dev. Faucet availability is not guaranteed. Use an Orchard-only testnet Unified Address; ensure received test funds are shielded in the target pool and confirmed before paying.

Consult the [watch-only setup](https://zecd.org/guide/watch-only.html). Initialize a separate watch-only fund wallet with the same fund account's UFVK, at or before the fund wallet birthday. A viewing key is confidential: it reveals extensive transaction history even though it cannot spend. Use a dedicated disposable fund, not an existing personal wallet.

Keep wallet directories **outside the project**. Use different loopback RPC ports for the fund spending wallet and the watch-only copy, e.g. 18233 and 18232. Use distinct strong RPC credentials and keep them private. Pin the zecd release you actually test. Configure the spender's `[spend] privacy_policy = "FullPrivacy"` and use Orchard-only receivers (see [addresses](https://zecd.org/guide/addresses.html)). Do not relax privacy if the wallet cannot form a fully shielded single-pool transaction.

Examples of CLI steps (check exact flags against `zecd --help` in installed version):
```sh
zecd --testnet --server https://testnet.lwd.zfnd.org:443 --datadir "$HOME/.silentaid-fund" init
zecd --testnet --server https://testnet.lwd.zfnd.org:443 --datadir "$HOME/.silentaid-student" init
# Export the fund UFVK privately as described in the official watch-only guide.
# Create a separate watch-only wallet with the fund UFVK and recorded birth height.
# Never paste the UFVK into chat, shell history, screenshots or public notes.
```

## C. Configure SilentAid

Copy `.env.example` to `.env`, set the following yourself, and do not commit it:
```dotenv
MODE=testnet
PORT=8080
OPERATOR_TOKEN=<random-32-or-more-character-secret>
AUDITOR_TOKEN=<different-random-32-or-more-character-secret>
RPC_URL=http://127.0.0.1:18232/
RPC_USER=<watch-only-rpc-user>
RPC_PASSWORD=<watch-only-rpc-password>
MIN_CONFIRMATIONS=2
```
Generate each role token locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Do not send the result anywhere. The application checks that `getwalletinfo.private_keys_enabled` is false, `chain` is test, and the wallet scan is complete. The app never calls a spending RPC. Its default web server listens on localhost only.

Run `npm start` and select Fund operator; unlock with the operator token. Ensure the sidebar says the read-only wallet is connected.

## D. End-to-end test

1. Create a program with budget of 0.05 TAZ and amount 0.01 TAZ (adjust to available test funds; reserve network fee separately).
2. Issue a fake eligibility reference, e.g. TEST-X-01, and securely copy the credential.
3. Select Student, redeem into a valid Orchard-only recipient address from the separate student wallet, and save the receipt. Attempt to redeem the same credential again: it should fail.
4. Return to Fund operator, unlock, review the claim and generate the ZIP-321 URI.
5. Review and sign the exact payment in a separate testnet wallet that supports that URI and FullPrivacy. **Do not sign the same claim twice.** If using zecd, run the optional Python helper:
   ```sh
   python3 scripts/pay_testnet.py
   ```
   It requires an explicit confirmation, refuses mainnet and non-Orchard recipients, limits a payout to 10 TAZ, uses `z_sendmany(..., "FullPrivacy")`, and journals attempts locally to avoid accidental retries. It is separate from the web server. Its live RPC contract is not yet tested; use the installed wallet docs if it rejects a legitimate request.
6. Copy the actual transaction ID after the wallet reports success. Wait for at least two confirmations and for the watch-only scan/enhancements to complete.
7. Enter the txid in SilentAid and click Verify testnet payout. A matching wallet transaction must be outgoing, confirmed, exact amount/address/memo, single-pool shielded, and not previously assigned to another claim.
8. Student: confirm status with receipt. Auditor: unlock using auditor token, recheck the payout, and privately export a proof if needed.
9. Record the actual txid and block evidence in a private test log; do not include the full recipient address or sensitive memo in public video. If all demo data is disposable, show only what is necessary and authorized.

Do not treat the guide as proof that the network flow succeeded. Record the exact commands, versions, results, date, and any unresolved errors. If live integration is blocked, present the limitation explicitly rather than substituting a fake txid.

### v0.2 alternative discovery
Instead of manually copying a transaction ID, click **Scan recent wallet history** once the separate spending wallet has broadcast the intended transfer and the watch-only wallet has synced. SilentAid searches the newest 200 wallet history entries for the exact recipient and private memo, rejects multiple candidate IDs, and still verifies full raw transaction and exact amount. It never sends money. A missing or rejected result does not authorize retrying a payment. Insert the actual known txid manually if it is outside the window. QR is generated locally from the same ZIP-321 URI.
