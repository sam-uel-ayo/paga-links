# Integration friction notes: Paga Collect (sandbox)

Found while building PayLink, a payment-link and reconciliation prototype on the Collect API. Each entry gives the symptom, the cause as far as I could establish it, and a suggestion. All entries were reproduced against `beta-collect.paga.com`.

## 1. Node.js `fetch` requests fail with a bare `system error`

- **Symptom:** every call from Node's built-in `fetch` returned HTTP 500 `{"referenceNumber":"","statusCode":"-1","statusMessage":"system error"}`. The same URL, keys, hash and IP worked from `curl`.
- **Cause:** Node's `fetch` sends `Accept-Language: *` by default. Sending `Accept-Language: en` makes the identical request succeed.
- **Why it hurts:** the error names nothing, the `referenceNumber` comes back empty, and it looks exactly like a bad key or a blocked IP. It cost hours to isolate by elimination.
- **Suggestion:** accept or ignore unusual `Accept-Language` values, or return a 400 that names the header.

## 2. IP whitelisting is hard to satisfy on modern hosting

- **Symptom:** the docs require registered IPs for every API, including the sandbox. Serverless platforms use rotating outbound addresses, so a deployed app cannot call the API reliably. A developer's own connection also changes IP between sessions.
- **Cause:** a design choice for security, but it conflicts with how many small merchants and developers now host.
- **Suggestion:** document recommended patterns for serverless hosting (for example a static-IP proxy), and consider a looser rule for the sandbox, such as an API-key-only mode or a wider allowed range.

## 3. `expiryDateTimeUTC` is documented as optional but is required in practice

- **Symptom:** `POST /paymentRequest` without it returned HTTP 500 with a raw Java message: `Cannot invoke "java.time.LocalDateTime.isBefore(...)" because "expiryDateTime" is null`.
- **Cause:** the default expiry mentioned in the docs is not applied (observed with `REQUEST_MONEY` in `paymentMethods`).
- **Suggestion:** apply the default server-side, or mark the field required, and return a 400 validation error. The current response also exposes an internal exception message to API callers.

## 4. `FUNDING_USSD` needs `payer.bankId`, which is not marked as conditional

- **Symptom:** status `109`, "Payer bank id must be provided when FUNDING_USSD payment method is included".
- **Cause:** `payer.bankId` is optional in the parameter table but required when `FUNDING_USSD` is requested.
- **Suggestion:** note the conditional requirement next to `payer.bankId` and in the `paymentMethods` description.

## 5. `/status` keeps its payment state in a nested field, and the outer code never changes

- **Symptom:** the outer `statusCode` is `"0"` for every reference that exists, paid or not. The real state is nested: `data.statusCode` is `"1"` (pending) before payment and `"0"` (success) after. After payment the `paymentMethods` list also disappears from the response.
- **Why it hurts:** reading the outer code alone suggests every request is successful. The documented sample does not show the nested field changing.
- **Suggestion:** document the nested field and its values in the `/status` section, and include the paid amount in the response.

## 6. The expiry time appears to shift by one hour between responses

- **Symptom:** a request created with `expiryDateTimeUTC` 24 hours ahead returned `2026-12-11T00:48:39` from `/paymentRequest` but `2026-12-10T23:48:39` from `/status`.
- **Cause:** not confirmed. It looks like the input is read as local time (UTC+1) in one place and UTC in another.
- **Suggestion:** document the timezone handling or return consistent values.

## 7. The response lists payment methods that were not requested

- **Symptom:** a request for `["BANK_TRANSFER","REQUEST_MONEY"]` returned four entries, adding `AGENT_DEPOSIT` and `MONEY_TRANSFER`, all with the same account number.
- **Impact:** minor, but a merchant building a pay page cannot assume the response mirrors the request.
- **Suggestion:** document which methods are always returned, or return only what was requested.

## 8. The callback hash is easy to get wrong when the JSON is parsed

- **Symptom:** the callback body carries `"outstandingBalance":0.00`. Standard JSON parsers turn this into `0`, but the hash is computed over the two-decimal string `"0.00"`. Hashing the parsed value fails verification.
- **Status:** documented, but easy to miss in the callback section.
- **Suggestion:** call it out in the callback hash description, with a worked example that shows the exact concatenated string.

## What worked well

- **Signed callbacks.** The documented hash verified on the first real payload, which is rare and makes the webhook trustworthy.
- **The bank transfer simulator.** Triggering a deposit and seeing a callback seconds later made end-to-end testing possible without any real money, and its list of scenarios (underpayment, overpayment, duplicates) is a useful test plan.
- **The payment request response.** Getting a temporary account number and a hosted pay link back in one call makes a "payment link" product quick to build.
- **Retry behaviour.** Knowing that a notification is retried until a 200 is returned made the right design obvious: acknowledge fast, and make processing idempotent.
