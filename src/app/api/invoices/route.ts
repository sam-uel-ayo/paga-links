import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { createPaymentRequest } from "@/lib/paga";
import { logEvent } from "@/lib/reconcile";

export async function GET() {
  const invoices = await sql`
    SELECT *
    FROM invoices
    ORDER BY created_at DESC, id DESC
  `;
  return NextResponse.json({ invoices });
}

export async function POST(req: NextRequest) {
  let body: {
    item?: unknown;
    amount?: unknown;
    customer_phone?: unknown;
    customer_email?: unknown;
    customer_name?: unknown;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const item = typeof body.item === "string" ? body.item.trim() : "";
  const amount = Number(body.amount);
  const customerPhone =
    typeof body.customer_phone === "string"
      ? body.customer_phone.trim() || null
      : null;
  const customerEmail =
    typeof body.customer_email === "string"
      ? body.customer_email.trim() || null
      : null;
  const customerName =
    typeof body.customer_name === "string"
      ? body.customer_name.trim() || null
      : null;

  if (!item) {
    return NextResponse.json({ error: "item is required" }, { status: 400 });
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json(
      { error: "amount must be a positive number" },
      { status: 400 }
    );
  }
  if (!customerPhone && !customerEmail) {
    return NextResponse.json(
      { error: "customer_phone or customer_email is required" },
      { status: 400 }
    );
  }

  const ref = `PL${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`;

  await sql`
    INSERT INTO invoices (ref, item, amount, customer_phone, customer_email, status)
    VALUES (${ref}, ${item}, ${amount}, ${customerPhone}, ${customerEmail}, ${"PENDING"})
  `;

  await logEvent(ref, "invoice_created", {
    item,
    amount,
    customer_phone: customerPhone,
    customer_email: customerEmail,
  });

  await logEvent(ref, "paga_request_sent", { ref, amount });

  const pagaRes = await createPaymentRequest({
    ref,
    amount,
    customer_phone: customerPhone,
    customer_email: customerEmail,
    customer_name: customerName,
  });

  const isOk =
    pagaRes.httpStatus >= 200 &&
    pagaRes.httpStatus < 300 &&
    typeof pagaRes.data === "object" &&
    pagaRes.data !== null &&
    pagaRes.data.statusCode === "0";

  if (!isOk) {
    await logEvent(ref, "paga_request_failed", pagaRes);
    return NextResponse.json(
      { error: "Paga paymentRequest failed", ref, paga: pagaRes },
      { status: 502 }
    );
  }

  await logEvent(ref, "paga_request_ok", pagaRes);

  const paymentMethods = Array.isArray(pagaRes.data.paymentMethods)
    ? pagaRes.data.paymentMethods
    : [];
  const requestMoney = paymentMethods.find(
    (m: { name?: string }) => m.name === "REQUEST_MONEY"
  );
  const payLink: string | null =
    requestMoney?.properties?.WebPaymentLink ?? null;
  const totalAmount =
    pagaRes.data.totalPaymentAmount != null
      ? Number(pagaRes.data.totalPaymentAmount)
      : amount;

  await sql`
    UPDATE invoices
    SET
      total_amount = ${totalAmount},
      payment_methods = ${JSON.stringify(paymentMethods)}::jsonb,
      pay_link = ${payLink}
    WHERE ref = ${ref}
  `;

  const origin = req.nextUrl.origin;
  const payUrl = `${origin}/pay/${ref}`;
  const digitsPhone = (customerPhone || "").replace(/\D/g, "");
  const message = `Pay for ${item} (Total: NGN ${totalAmount.toFixed(2)}): ${payUrl}`;
  const whatsappUrl = `https://wa.me/${digitsPhone}?text=${encodeURIComponent(message)}`;

  return NextResponse.json({ ref, payUrl, whatsappUrl }, { status: 201 });
}
