# Project
PayLink: SME payment links with auto-reconciliation on Paga Collect (SANDBOX only).
Merchant creates an invoice, shares a pay link over WhatsApp, customer pays, Paga calls our callback, we verify and mark the invoice PAID, and a live inspector panel shows every step.
Purpose: a demo for a Paga Engine "Technical Integration Intern" application. It must be clear, correct and explainable line by line.

# Stack
- Next.js App Router, TypeScript, Tailwind. Source in `src/`.
- Neon Postgres via `@neondatabase/serverless`, raw SQL, helper in `src/lib/db.ts` (`sql` tagged template). No ORM.
- Paga client in `src/lib/paga.ts`.
- No filesystem storage. All state lives in Postgres.
- Env vars are in `.env.local`: PAGA_PUBLIC_KEY, PAGA_SECRET_KEY, PAGA_HASH_KEY, APP_URL, DATABASE_URL, DATABASE_URL_UNPOOLED. NEVER print, log or hardcode them. Read from `process.env` only.
- Run scripts with: `node --env-file=.env.local --import tsx scripts/<name>.ts`
- Existing scripts: `scripts/migrate.ts` (creates tables), `scripts/smoke.ts` (calls /banks and /status).

# Database
- `invoices`: id, ref (unique), item, amount NUMERIC, customer_phone, customer_email, status (PENDING | PAID | FAILED | EXPIRED, default PENDING), paga_txn_id, created_at, paid_at.
- `webhook_events`: id, ref, step, detail JSONB, created_at.

# Paga API facts (from official docs, verified)
- Sandbox base URL: https://beta-collect.paga.com (live is collect.paga.com; never use live).
- All calls are POST with JSON bodies.
- Auth: HTTP Basic, base64(PAGA_PUBLIC_KEY:PAGA_SECRET_KEY), PLUS a `hash` header = SHA-512 hex of the specified fields concatenated in order, followed by PAGA_HASH_KEY. The hash key is never sent.
- Sandbox calls only work from IP addresses whitelisted in the Paga sandbox dashboard (Developer Tools > IP Whitelist). Currently the developer's laptop IP is whitelisted, so develop and test locally.

## Known gotcha (verified)
- ALWAYS send the header `"Accept-Language": "en"` on every Paga request. Node fetch's default `accept-language: *` makes Paga's sandbox return HTTP 500 `{"statusCode":"-1","statusMessage":"system error"}`. Never remove this header.
- `/status` for an unknown reference returns HTTP 200 with statusCode "-1" and "no record found for reference ..."; that is normal, not a failure of auth.

## POST /paymentRequest
- hash = referenceNumber + amount + currency + payer.phoneNumber + payer.email + payee.accountNumber + payee.phoneNumber + payee.bankId + payee.bankAccountNumber + hashKey. Skip fields that are not sent. (Check amount formatting against a real sandbox response if the hash is rejected.)
- Required body fields: referenceNumber (unique), amount, currency "NGN", payer { name, and phoneNumber or email }, payee { name }, isSuppressMessages, payerCollectionFeeShare, payeeCollectionFeeShare (the two must sum to less than 1.0 or exactly as the docs allow; use payer 1.0 / payee 0.0 as in the docs sample), callBackUrl, paymentMethods (e.g. ["BANK_TRANSFER","FUNDING_USSD","REQUEST_MONEY"]).
- Optional: expiryDateTimeUTC (within one week), redirectUrl, isAllowPartialPayments, isAllowOverPayments, displayBankDetailToPayer.
- Response paymentMethods[]: BANK_TRANSFER -> properties.AccountNumber and bankName; REQUEST_MONEY -> properties.WebPaymentLink (hosted Paga pay link); FUNDING_USSD -> properties.USSDShortCode.
- Also returns requestAmount, totalPaymentAmount, expiryDateTimeUTC.

## POST /status
- Body { referenceNumber }. hash = referenceNumber + hashKey.

## POST /banks
- Body { referenceNumber }. hash = referenceNumber + hashKey. Returns banks[] with name, uuid, sortCode.

## Payment request callback (Paga -> us)
- Body fields: event (e.g. PAYMENT_COMPLETE), notificationId, statusCode, statusMessage, externalReferenceNumber (OUR ref), state (e.g. CONSUMED), outstandingBalance, paymentAmount, cumulativePaymentAmount, collectionFee, fundingDetails { ... }, hash.
- hash = SHA-512(notificationId + statusCode + externalReferenceNumber + state + outstandingBalance + hashKey). If outstandingBalance is null, omit it; otherwise format with two decimals and no commas (0 becomes "0.00").
- Paga retries each notification up to 3 times until we return HTTP 200. Always respond 200 quickly with { "status": "SUCCESS" }, including for duplicates and for hash failures we want to log (never throw a 500).
- Sandbox callbacks come from 51.136.123.148. Optionally log (do not rely on) the request IP as an extra layer. The hash check is the primary authenticity check.
- callBackUrl must be publicly reachable. Locally, use a tunnel (cloudflared or ngrok) and set APP_URL to the tunnel URL. localhost cannot receive callbacks.

# Business rules
- Idempotent and atomic: `UPDATE invoices SET status='PAID', paid_at=now(), paga_txn_id=$2 WHERE ref=$1 AND status='PENDING'`. Check rows affected. If 0 rows, log step "duplicate_ignored" and still return 200.
- Unknown reference in a callback: log "unknown_ref" and return 200.
- Log every step to webhook_events with these step names: invoice_created, paga_request_sent, paga_request_ok, callback_received, hash_valid, hash_invalid, status_checked, marked_paid, duplicate_ignored, unknown_ref, recheck_requested. Mask secrets in detail JSON (never store keys or the hash key).
- References are generated by us: short, unique, URL-safe (e.g. "PL" + timestamp + random).

# Routes to build
- POST /api/invoices: validate, insert PENDING, call createPaymentRequest, return { ref, payUrl, whatsappUrl }.
- GET /api/invoices: list newest first.
- GET /api/events: latest webhook_events (optionally filtered by ref).
- POST /api/paga/callback: the callback handler above.
- POST /api/invoices/[ref]/recheck: re-query /status and apply the same paid logic (covers delayed webhooks).
- POST /api/invoices/[ref]/replay: re-send the last stored callback payload to our own callback route to demo idempotency.
- Pages: `/` (dashboard + inspector) and `/pay/[ref]` (customer page).

# UI requirements
- Dashboard: create-invoice form, invoice table polling every 2s with status badges, a live inspector panel (webhook_events as a timeline, newest on top), a "Re-check status" button and a "Replay callback" button.
- Pay page `/pay/[ref]`: mobile-first; big amount, item, Paga bank-transfer details (bank name + account number), the Paga WebPaymentLink button, auto-refresh until PAID, then a clear success state.
- WhatsApp: a "Send on WhatsApp" button that opens `https://wa.me/<phone>?text=<encoded message with item, amount and pay link>`. No WhatsApp Cloud API.
- Design: calm fintech look. Off-white background, one strong accent colour, monospace for references and amounts, generous spacing, subtle motion on PAID. Not a generic Tailwind template.

# Coding rules
- Small files, clear comments explaining the WHY, no extra dependencies unless asked.
- Never log secrets. Mask keys in any printed output.
- One task at a time. After each task, tell me exactly how to run and test it, and what output proves it works.
- Do not touch `.env*` files or commit anything secret.
- Keep a running list of integration friction points in `FRICTION.md` (symptom, cause, suggested fix for Paga). Already known:
  1. Node fetch sends `Accept-Language: *` -> Paga sandbox returns HTTP 500 "system error" with an empty referenceNumber; no hint about the header; curl works.
  2. Mandatory IP whitelisting conflicts with serverless hosts (Vercel has no fixed outbound IP) and with laptop/mobile connections whose IPs change.
  3. /status sample response has no explicit paid/state field; paid status must be inferred from amounts or the callback.
  4. Two different documented hash recipes for /paymentRequest exist in third-party specs vs the official docs.

# Known gotcha 2 (verified)
- ALWAYS send `expiryDateTimeUTC` on /paymentRequest (24h ahead, format "YYYY-MM-DDTHH:mm:ss", no Z). The docs list it as optional, but omitting it makes the sandbox return HTTP 500 with a Java NullPointerException message about "expiryDateTime is null". It is not part of the hash.

# Known gotcha 3 (verified)
- paymentMethods must be ["BANK_TRANSFER","REQUEST_MONEY"]. FUNDING_USSD returns status 109 "Payer bank id must be provided when FUNDING_USSD payment method is included". Do not add it.
- Callback events seen in docs: PAYMENT_COMPLETE, PAYMENT_REQUEST_EXPIRED, PAYMENT_ERROR (PARTIAL_PAYMENT is mentioned by a third-party source, unverified). Only mark PAID on a full payment; map expiry to EXPIRED and errors to FAILED; log everything.

# Verified from a real sandbox payment
- Callback hash formula CONFIRMED against a real payload: SHA-512(notificationId + statusCode + externalReferenceNumber + state + outstandingBalance as "0.00" + hashKey).
- Real callback: event PAYMENT_COMPLETE, state CONSUMED, outstandingBalance 0.00, paymentAmount 1018.6, cumulativePaymentAmount 1018.6, collectionFee 18.6 (invoice of 1000; payer pays the fee), fundingDetails.paymentReferenceNumber = simulator ref.
- invoices.total_amount = totalPaymentAmount from the /paymentRequest response (amount + fee). Add this column.
- The simulator needs the temporary account number from BANK_TRANSFER properties; send totalPaymentAmount, not the invoice amount.

# /status payment state (VERIFIED on real sandbox data)
- Response shape: { statusCode "0" (outer, always "0" if the reference exists), data: { statusCode, statusMessage, requestAmount, totalPaymentAmount, expiryDateTimeUTC, ... } }.
- The payment state is the NESTED code `data.data.statusCode` (our getStatus returns { httpStatus, data } so it is `res.data.data.statusCode`):
  "1" = pending (also lists paymentMethods), "0" = paid/success (paymentMethods gone), "-2" = expired, "-3" = cancelled.
- requestAmount/totalPaymentAmount are the QUOTED figures, not what was paid. Never compare them to decide PAID.
- Unknown reference: outer statusCode "-1", "no record found".

# Final paid rules
- Callback: verify hash AND event PAYMENT_COMPLETE AND state CONSUMED AND outstandingBalance 0 AND cumulativePaymentAmount >= invoices.total_amount -> atomic UPDATE to PAID. Then call /status and log `status_confirmed` (nested code "0") or `status_mismatch` (anything else) with the raw response. Do not block on /status.
- Recheck button: call /status; nested "0" -> mark PAID (atomic, only from PENDING); "1" -> stay PENDING; "-2" -> EXPIRED; "-3" -> FAILED. Log `recheck_requested` and `status_checked`.
