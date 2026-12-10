import crypto from "crypto";
import { sql } from "../src/lib/db";
import { createPaymentRequest } from "../src/lib/paga";

async function main() {
  const ref = `PL${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`;
  const item = "Test item";
  const amount = 1000;
  const customerPhone = "+2348031234567";

  const [invoice] = await sql`
    INSERT INTO invoices (ref, item, amount, customer_phone, status)
    VALUES (${ref}, ${item}, ${amount}, ${customerPhone}, ${"PENDING"})
    RETURNING ref, item, amount, customer_phone, customer_email, status
  `;

  console.log("Inserted invoice:", invoice);

  const res = await createPaymentRequest({
    ref,
    amount,
    customer_phone: customerPhone,
  });
  console.log("Paga response:", JSON.stringify(res, null, 2));

  if (res.data?.totalPaymentAmount != null) {
    await sql`
      UPDATE invoices
      SET total_amount = ${res.data.totalPaymentAmount}
      WHERE ref = ${ref}
    `;
  }

  const methods: Array<{ name?: string; properties?: Record<string, string> }> =
    Array.isArray(res.data?.paymentMethods) ? res.data.paymentMethods : [];

  const requestMoney = methods.find((m) => m.name === "REQUEST_MONEY");
  const bankTransfer = methods.find((m) => m.name === "BANK_TRANSFER");

  console.log(
    "WebPaymentLink:",
    requestMoney?.properties?.WebPaymentLink ?? "N/A"
  );
  console.log(
    "Bank Transfer Account Number:",
    bankTransfer?.properties?.AccountNumber ?? "N/A",
    bankTransfer?.properties?.bankName
      ? `(${bankTransfer.properties.bankName})`
      : ""
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
