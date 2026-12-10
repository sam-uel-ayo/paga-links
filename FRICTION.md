
## 5. expiryDateTimeUTC documented as optional but required in practice
- Symptom: POST /paymentRequest without expiryDateTimeUTC returns HTTP 500, statusCode -1, with a raw Java error ("Cannot invoke LocalDateTime.isBefore ... because expiryDateTime is null").
- Cause: the default expiry mentioned in the docs is not applied (sandbox, REQUEST_MONEY included in paymentMethods).
- Suggested fix: apply the default server-side, or mark the field Required in the docs, and return a 400 validation error instead of leaking a stack-trace-style message.

## 6. USSD method needs payer.bankId, which the sample request omits
- Symptom: status 109 "Payer bank id must be provided when FUNDING_USSD payment method is included".
- Cause: payer.bankId is marked optional in the parameter table, but is required when FUNDING_USSD is in paymentMethods; the Python SDK sample uses FUNDING_USSD without a bankId.
- Suggested fix: document the conditional requirement next to payer.bankId and in the paymentMethods description.

## 7. /status payment state is only in a nested field, and the outer code never changes
- Symptom: /status returns outer statusCode "0" for every known reference. The real state is nested: data.statusCode "1"/"pending" before payment, "0"/"success" after. The documented sample does not show this, and the paid response drops the paymentMethods list.
- Suggested fix: document the nested field and its values in the /status section.

## 8. Expiry time appears shifted by one hour
- Symptom: expiryDateTimeUTC sent as 24h ahead (UTC) is echoed as 00:48:39 in /paymentRequest but 23:48:39 in /status, one hour earlier.
- Suggested fix: document the timezone handling, or return consistent values.
