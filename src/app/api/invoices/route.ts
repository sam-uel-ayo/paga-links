import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { createPaymentRequest, getStatus } from "@/lib/paga";
import {
  backfillFromStatus,
  logEvent,
  markInvoiceTerminal,
} from "@/lib/reconcile";
import { attachVisitorCookie, getOrCreateVisitorId } from "@/lib/visitor";

export async function GET(req: NextRequest) {
  const { visitorId, isNew } = getOrCreateVisitorId(req);

  const invoices = await sql`
    SELECT *
    FROM invoices
    WHERE visitor_id = ${visitorId}
    ORDER BY created_at DESC, id DESC
  `;

  const res = NextResponse.json({ invoices });
  return attachVisitorCookie(res, visitorId, isNew);
}

export async function POST(req: NextRequest) {
  const { visitorId, isNew } = getOrCreateVisitorId(req);
  const respond = (data: unknown, status: number) =>
    attachVisitorCookie(
      NextResponse.json(data, { status }),
      visitorId,
      isNew
    );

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
    return respond({ error: "Invalid JSON body" }, 400);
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
    return respond({ error: "item is required" }, 400);
  }
  if (item.length > 60) {
    return respond({ error: "item must be 60 characters or fewer" }, 400);
  }
  if (!Number.isFinite(amount) || amount < 100 || amount > 50000) {
    return respond(
      { error: "amount must be between 100 and 50000 NGN" },
      400
    );
  }
  if (!customerPhone && !customerEmail) {
    return respond(
      { error: "customer_phone or customer_email is required" },
      400
    );
  }

  const [{ cnt }] = await sql`
    SELECT COUNT(*)::int AS cnt
    FROM invoices
    WHERE visitor_id = ${visitorId}
      AND created_at >= now() - interval '1 hour'
  `;

  if (cnt >= 10) {
    return respond(
      { error: "Rate limit exceeded: maximum 10 invoices per hour" },
      429
    );
  }

  const ref = `PL${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`;

  await sql`
    INSERT INTO invoices (ref, item, amount, customer_phone, customer_email, status, visitor_id)
    VALUES (${ref}, ${item}, ${amount}, ${customerPhone}, ${customerEmail}, ${"PENDING"}, ${visitorId})
  `;

  await logEvent(ref, "invoice_created", {
    item,
    amount,
    customer_phone: customerPhone,
    customer_email: customerEmail,
  });

  await logEvent(ref, "paga_request_sent", { ref, amount });

  let totalAmount = amount;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);

  let pagaRes: Awaited<ReturnType<typeof createPaymentRequest>> | null = null;
  let requestError: unknown = null;

  try {
    pagaRes = await createPaymentRequest(
      {
        ref,
        amount,
        customer_phone: customerPhone,
        customer_email: customerEmail,
        customer_name: customerName,
      },
      controller.signal
    );
  } catch (err) {
    requestError = err;
  } finally {
    clearTimeout(timer);
  }

  if (requestError) {
    await logEvent(ref, "paga_request_timeout", {
      aborted: controller.signal.aborted,
      error:
        requestError instanceof Error
          ? requestError.message
          : String(requestError),
    });

    try {
      const statusRes = await getStatus(ref);
      const result = await backfillFromStatus(ref, statusRes);
      if (result.backfilled) {
        totalAmount = result.totalAmount ?? amount;
      } else {
        await markInvoiceTerminal(ref, "FAILED");
        await logEvent(ref, "paga_request_failed", statusRes);
        return respond(
          {
            error:
              "Payment request timed out and could not be confirmed with Paga. Please try again.",
            ref,
          },
          502
        );
      }
    } catch (statusErr) {
      await markInvoiceTerminal(ref, "FAILED");
      await logEvent(ref, "paga_request_failed", {
        error:
          statusErr instanceof Error ? statusErr.message : String(statusErr),
      });
      return respond(
        {
          error:
            "Payment request timed out while reaching Paga. Please try again.",
          ref,
        },
        502
      );
    }
  } else if (pagaRes) {
    const isOk =
      pagaRes.httpStatus >= 200 &&
      pagaRes.httpStatus < 300 &&
      typeof pagaRes.data === "object" &&
      pagaRes.data !== null &&
      pagaRes.data.statusCode === "0";

    if (!isOk) {
      await markInvoiceTerminal(ref, "FAILED");
      await logEvent(ref, "paga_request_failed", pagaRes);
      return respond(
        { error: "Paga paymentRequest failed", ref, paga: pagaRes },
        502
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
    totalAmount =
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
  }

  const baseUrl = (
    process.env.PUBLIC_BASE_URL || req.nextUrl.origin
  ).replace(/\/$/, "");
  const payUrl = `${baseUrl}/pay/${ref}`;
  const digitsPhone = (customerPhone || "").replace(/\D/g, "");
  const message = `Pay for ${item} (Total: NGN ${totalAmount.toFixed(2)}): ${payUrl}`;
  const whatsappUrl = `https://wa.me/${digitsPhone}?text=${encodeURIComponent(message)}`;

  return respond({ ref, payUrl, whatsappUrl }, 201);
}
