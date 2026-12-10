# PayLink

**SME payment links with webhook auto-reconciliation, built on Paga Collect (sandbox).**

A merchant creates an invoice, shares the pay link on WhatsApp, the customer pays by bank transfer, and Paga's callback marks the invoice **PAID** automatically. A live inspector shows every step of the integration as it happens: request sent, callback received, hash verified, invoice marked paid, status confirmed.

> Sandbox only. No real money moves. Built as a working prototype to explore the merchant-side problems Paga Engine's integration team deals with: delayed or duplicate notifications, and knowing for certain whether a customer has paid.

Built by Samuel Ayomide Adeyemi.

---

## What it demonstrates

- **Verified callbacks.** Every Paga notification is checked against its SHA-512 hash before anything changes.
- **Idempotency.** A replayed or retried callback never credits an invoice twice (an atomic `PENDING -> PAID` update; the second attempt is logged as `duplicate_ignored`).
- **Re-check instead of trust.** After a callback, and from a "Re-check status" button, the app asks Paga's `/status` endpoint directly. This covers delayed or missed callbacks.
- **Observability.** Every step is written to an event log and shown as a timeline, which is the thing a support engineer actually wants when a merchant says "my customer paid but I don't see it".
- **Edge-case handling.** Expiry and error events map to `EXPIRED` and `FAILED`; unknown references and bad hashes are logged and still acknowledged with HTTP 200 so Paga does not retry forever.

## Try it

1. Open the app and create a payment link (amount between NGN 100 and 50,000).
2. Open the invoice's pay page. It shows the temporary account number and the exact total (the invoice amount plus Paga's collection fee, which the payer carries).
3. Open the [Paga bank transfer simulator](https://qa-developer-portal.paga.com/simulate/inbound-bank-deposit), enter the account number and total, currency NGN, sender bank Access Bank, and select **Trigger Deposit**.
4. Watch the pay page and the dashboard flip to **PAID** on their own, with the inspector timeline filling in.
5. Select the invoice and click **Replay callback**. The same signed payload arrives again, its hash is valid, and the app logs `duplicate_ignored` while the invoice stays PAID.

## How it works

```mermaid
sequenceDiagram
    participant M as Merchant (dashboard)
    participant A as PayLink app
    participant P as Paga Collect (sandbox)
    participant C as Customer

    M->>A: Create invoice
    A->>P: POST /paymentRequest (callBackUrl set)
    P-->>A: account number, pay link, total (amount + fee)
    A-->>M: pay URL + WhatsApp share link
    M->>C: Send link on WhatsApp
    C->>P: Bank transfer to the temporary account
    P->>A: POST /api/paga/callback (signed)
    A->>A: Verify hash, check event and amounts
    A->>A: Atomic UPDATE ... WHERE status = 'PENDING'
    A->>P: POST /status (confirm)
    A-->>C: Pay page flips to PAID
```

### The rules for marking an invoice paid

An invoice becomes `PAID` only when **all** of these are true:

1. The callback hash verifies.
2. `event` is `PAYMENT_COMPLETE` and `state` is `CONSUMED`.
3. `outstandingBalance` is 0.
4. `cumulativePaymentAmount` is at least the quoted total stored when the request was created.

The update is `UPDATE invoices SET status = 'PAID' ... WHERE ref = $1 AND status = 'PENDING'`, and the number of affected rows decides whether this was the first delivery or a duplicate.

After that the app calls `/status` and records whether Paga agrees (`status_confirmed` or `status_mismatch`). The "Re-check status" button applies the same logic from the status response alone: nested `data.statusCode` of `0` means paid, `1` pending, `-2` expired, `-3` cancelled.

### Callback hash

```
SHA-512( notificationId + statusCode + externalReferenceNumber + state + outstandingBalance + hashKey )
```

`outstandingBalance` must be formatted with two decimals (`0` becomes `"0.00"`), and omitted if null. JSON parsing turns `0.00` into `0`, so the value has to be re-formatted before hashing.

## Stack

- Next.js (App Router) and TypeScript, Tailwind for styling
- Neon Postgres via `@neondatabase/serverless` (raw SQL, no ORM)
- No other runtime dependencies

## Project layout

```
src/lib/paga.ts          Paga client: hashing, createPaymentRequest, getStatus, verifyCallbackHash
src/lib/reconcile.ts     Shared paid / expired / failed decision logic (callback + re-check)
src/lib/db.ts            Neon client
src/lib/visitor.ts       Per-visitor cookie so each visitor only sees their own invoices
src/app/api/invoices     Create / list invoices, re-check, replay
src/app/api/events       Event timeline
src/app/api/paga/callback  Paga webhook endpoint
src/app/page.tsx         Dashboard and live inspector
src/app/pay/[ref]        Customer pay page
scripts/                 migrate.ts, smoke.ts and small diagnostic helpers
FRICTION.md              Integration friction points found while building this
```

## API routes

| Route | Purpose |
|---|---|
| `POST /api/invoices` | Validate, store as PENDING, create the Paga payment request, return pay URL and WhatsApp link |
| `GET /api/invoices` | The current visitor's invoices, newest first |
| `GET /api/invoices/[ref]` | One invoice (used by the pay page to poll) |
| `POST /api/invoices/[ref]/recheck` | Ask Paga `/status` and reconcile |
| `POST /api/invoices/[ref]/replay` | Re-send the last stored callback to the callback route (idempotency demo) |
| `GET /api/events?ref=` | Latest 100 events for the visitor's invoices |
| `POST /api/paga/callback` | Paga webhook: verify, reconcile, always answers `200 {"status":"SUCCESS"}` |

Event steps logged: `invoice_created`, `paga_request_sent`, `paga_request_ok`, `callback_received`, `callback_ip_unexpected`, `hash_valid`, `hash_invalid`, `unknown_ref`, `marked_paid`, `duplicate_ignored`, `status_confirmed`, `status_mismatch`, `recheck_requested`, `status_checked`, `replay_sent`.

## Run it locally

You need Node 20+, a Paga **sandbox** account with API keys, and a Postgres database (a free Neon database works).

```bash
npm install
cp .env.example .env.local      # then fill in the values
node --env-file=.env.local --import tsx scripts/migrate.ts
npm run build && npm start      # or: npm run dev
```

Environment variables (names only, never commit values):

```
PAGA_PUBLIC_KEY=
PAGA_SECRET_KEY=
PAGA_HASH_KEY=
DATABASE_URL=
APP_URL=http://localhost:3000
PUBLIC_BASE_URL=            # public URL used in pay links and WhatsApp messages
CALLBACK_URL_OVERRIDE=      # public URL of /api/paga/callback (defaults to APP_URL + /api/paga/callback)
```

Two things the Paga sandbox requires:

1. **Your server's public IP must be whitelisted** in the sandbox business dashboard (Developer Tools, IP Whitelist). Requests from other addresses are rejected.
2. **The callback URL must be publicly reachable.** Locally, run a tunnel (for example `ngrok http 3000`) and put its URL in `PUBLIC_BASE_URL` and `CALLBACK_URL_OVERRIDE`.

A quick check that your keys, hash and IP are right:

```bash
node --env-file=.env.local --import tsx scripts/smoke.ts
```

It should return a bank list from `/banks` and a "no record found" reply from `/status`.

## Integration notes

Things I verified against the sandbox while building (full detail in [FRICTION.md](./FRICTION.md)):

- Node's `fetch` sends `Accept-Language: *` by default, and the sandbox answers with a bare HTTP 500 `system error`. Sending `Accept-Language: en` fixes it.
- `expiryDateTimeUTC` is documented as optional but omitting it causes a 500 with a Java error message.
- `FUNDING_USSD` requires `payer.bankId`; this prototype uses `BANK_TRANSFER` and `REQUEST_MONEY`.
- `/status` reports payment state in a nested `data.statusCode`; the outer code is `0` for any known reference.
- Callbacks arrive from Paga's documented sandbox address and carry a hash that verifies exactly as documented.

## Limitations and next steps

- **Hosting.** The sandbox only accepts calls from whitelisted IPs, so the app needs a fixed outbound address. This prototype runs from a whitelisted machine behind a tunnel. Serverless hosting would need a static-IP proxy.
- **Partial and over-payments.** Paga's simulator guide lists underpayment and overpayment as scenarios to test. The prototype currently marks PAID only on a full payment; a `PARTIALLY_PAID` state is the natural next addition.
- **Multi-merchant.** There are no merchant accounts. Each visitor sees only their own invoices through a cookie, and invoice creation is rate limited.
- **Receipts.** WhatsApp is a share link, not the Cloud API. An email or WhatsApp receipt on `PAID` would be next.
- **Settlement.** Reconciliation stops at "Paga confirmed the payment". Matching against settlement or payout reports is out of scope.

## Notes on how this was built

Developed with AI coding assistants (Gemini CLI / Antigravity) for code generation, while I directed the design, tested every behaviour against the live sandbox, and debugged the failures recorded in `FRICTION.md`.
