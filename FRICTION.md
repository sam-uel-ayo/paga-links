
## 5. expiryDateTimeUTC documented as optional but required in practice
- Symptom: POST /paymentRequest without expiryDateTimeUTC returns HTTP 500, statusCode -1, with a raw Java error ("Cannot invoke LocalDateTime.isBefore ... because expiryDateTime is null").
- Cause: the default expiry mentioned in the docs is not applied (sandbox, REQUEST_MONEY included in paymentMethods).
- Suggested fix: apply the default server-side, or mark the field Required in the docs, and return a 400 validation error instead of leaking a stack-trace-style message.

## 6. USSD method needs payer.bankId, which the sample request omits
- Symptom: status 109 "Payer bank id must be provided when FUNDING_USSD payment method is included".
- Cause: payer.bankId is marked optional in the parameter table, but is required when FUNDING_USSD is in paymentMethods; the Python SDK sample uses FUNDING_USSD without a bankId.
- Suggested fix: document the conditional requirement next to payer.bankId and in the paymentMethods description.
