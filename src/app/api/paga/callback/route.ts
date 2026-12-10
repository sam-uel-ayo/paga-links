import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getStatus, PagaCallbackBody, verifyCallbackHash } from "@/lib/paga";

async function logEvent(ref: string | null, step: string, detail: unknown) {
  await sql`
    INSERT INTO webhook_events (ref, step, detail)
    VALUES (${ref}, ${step}, ${JSON.stringify(detail ?? {})}::jsonb)
  `;
}

export async function POST(req: NextRequest) {
  const ok = () => NextResponse.json({ status: "SUCCESS" }, { status: 200 });

  let body: PagaCallbackBody;
  try {
    body = (await req.json()) as PagaCallbackBody;
  } catch {
    return ok();
  }

  const ref =
    typeof body?.externalReferenceNumber === "string" &&
    body.externalReferenceNumber.trim() !== ""
      ? body.externalReferenceNumber
      : null;

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    null;

  try {
    await logEvent(ref, "callback_received", { ip, body });

    if (!verifyCallbackHash(body)) {
      await logEvent(ref, "hash_invalid", {
        receivedHash: body?.hash ?? null,
      });
      return ok();
    }

    await logEvent(ref, "hash_valid", {
      event: body.event ?? null,
      state: body.state ?? null,
    });

    if (!ref) {
      await logEvent(null, "unknown_ref", {
        externalReferenceNumber: body?.externalReferenceNumber ?? null,
      });
      return ok();
    }

    const [invoice] = await sql`
      SELECT id, ref, amount, total_amount, status
      FROM invoices
      WHERE ref = ${ref}
    `;

    if (!invoice) {
      await logEvent(ref, "unknown_ref", { externalReferenceNumber: ref });
      return ok();
    }

    const expectedTotal = Number(invoice.total_amount ?? invoice.amount);
    const outstandingZero =
      body.outstandingBalance !== null &&
      body.outstandingBalance !== undefined &&
      body.outstandingBalance !== "" &&
      Number(body.outstandingBalance) === 0;
    const cumulativePaid = Number(body.cumulativePaymentAmount ?? 0);

    const isFullPayment =
      body.event === "PAYMENT_COMPLETE" &&
      body.state === "CONSUMED" &&
      outstandingZero &&
      cumulativePaid >= expectedTotal;

    if (isFullPayment) {
      const fundingRef =
        typeof body.fundingDetails?.paymentReferenceNumber === "string"
          ? body.fundingDetails.paymentReferenceNumber
          : null;
      const pagaTxnId = fundingRef || body.notificationId || null;

      // Atomic update from PENDING ensures duplicate callbacks are idempotent
      const updated = await sql`
        UPDATE invoices
        SET status = 'PAID', paid_at = now(), paga_txn_id = ${pagaTxnId}
        WHERE ref = ${ref} AND status = 'PENDING'
        RETURNING ref
      `;

      if (updated.length > 0) {
        await logEvent(ref, "marked_paid", {
          pagaTxnId,
          paymentAmount: body.paymentAmount ?? null,
          cumulativePaymentAmount: body.cumulativePaymentAmount ?? null,
        });
      } else {
        await logEvent(ref, "duplicate_ignored", {
          currentStatus: invoice.status,
          event: body.event,
        });
      }
    } else if (body.event === "PAYMENT_REQUEST_EXPIRED") {
      await sql`
        UPDATE invoices
        SET status = 'EXPIRED'
        WHERE ref = ${ref} AND status = 'PENDING'
      `;
    } else if (body.event === "PAYMENT_ERROR") {
      await sql`
        UPDATE invoices
        SET status = 'FAILED'
        WHERE ref = ${ref} AND status = 'PENDING'
      `;
    }

    // Secondary cross-check with /status; never block or fail the 200 response
    try {
      const statusRes = await getStatus(ref);
      const nestedCode = statusRes.data?.data?.statusCode;
      const step = nestedCode === "0" ? "status_confirmed" : "status_mismatch";
      await logEvent(ref, step, statusRes);
    } catch (err) {
      await logEvent(ref, "status_mismatch", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  } catch (err) {
    console.error("Callback handler error:", err);
  }

  return ok();
}
