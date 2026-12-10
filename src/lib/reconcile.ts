import { sql } from "@/lib/db";
import type { PagaCallbackBody } from "@/lib/paga";

export interface ReconcileInvoice {
  ref: string;
  amount: number | string;
  total_amount?: number | string | null;
  status: string;
}

export async function logEvent(
  ref: string | null,
  step: string,
  detail: unknown
) {
  await sql`
    INSERT INTO webhook_events (ref, step, detail)
    VALUES (${ref}, ${step}, ${JSON.stringify(detail ?? {})}::jsonb)
  `;
}

/** Atomically transitions a PENDING invoice to PAID; logs duplicate_ignored if already settled. */
export async function markInvoicePaid(
  ref: string,
  currentStatus: string,
  pagaTxnId: string | null,
  detail: Record<string, unknown>
) {
  const updated = await sql`
    UPDATE invoices
    SET status = 'PAID', paid_at = now(), paga_txn_id = ${pagaTxnId}
    WHERE ref = ${ref} AND status = 'PENDING'
    RETURNING ref
  `;

  if (updated.length > 0) {
    await logEvent(ref, "marked_paid", { pagaTxnId, ...detail });
    return true;
  }

  await logEvent(ref, "duplicate_ignored", {
    currentStatus,
    ...detail,
  });
  return false;
}

export async function markInvoiceTerminal(
  ref: string,
  targetStatus: "EXPIRED" | "FAILED"
) {
  await sql`
    UPDATE invoices
    SET status = ${targetStatus}
    WHERE ref = ${ref} AND status = 'PENDING'
  `;
}

/** Applies callback payment/expiry/error rules from GEMINI.md. */
export async function applyCallbackOutcome(
  invoice: ReconcileInvoice,
  body: PagaCallbackBody
) {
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

    await markInvoicePaid(invoice.ref, invoice.status, pagaTxnId, {
      paymentAmount: body.paymentAmount ?? null,
      cumulativePaymentAmount: body.cumulativePaymentAmount ?? null,
    });
  } else if (body.event === "PAYMENT_REQUEST_EXPIRED") {
    await markInvoiceTerminal(invoice.ref, "EXPIRED");
  } else if (body.event === "PAYMENT_ERROR") {
    await markInvoiceTerminal(invoice.ref, "FAILED");
  }
}

/** Applies /status nested statusCode rules: "0" -> PAID, "1" -> PENDING, "-2" -> EXPIRED, "-3" -> FAILED. */
export async function applyStatusOutcome(
  invoice: ReconcileInvoice,
  statusRes: { httpStatus: number; data: Record<string, unknown> | string }
) {
  const data =
    typeof statusRes.data === "object" && statusRes.data !== null
      ? (statusRes.data as { data?: Record<string, unknown> }).data
      : undefined;
  const nestedCode =
    typeof data?.statusCode === "string" ? data.statusCode : undefined;

  if (nestedCode === "0") {
    const txnId =
      (typeof data?.paymentReferenceNumber === "string" &&
        data.paymentReferenceNumber) ||
      (typeof data?.transactionId === "string" && data.transactionId) ||
      null;
    await markInvoicePaid(invoice.ref, invoice.status, txnId, {
      source: "recheck",
      statusCode: nestedCode,
    });
  } else if (nestedCode === "-2") {
    await markInvoiceTerminal(invoice.ref, "EXPIRED");
  } else if (nestedCode === "-3") {
    await markInvoiceTerminal(invoice.ref, "FAILED");
  }
}

/**
 * Backfills payment_methods, pay_link, and total_amount from a /status response
 * when Paga has the request (nested statusCode "1") but local details were lost.
 */
export async function backfillFromStatus(
  ref: string,
  statusRes: { httpStatus: number; data: Record<string, unknown> | string },
  markFailedIfMissing = false
): Promise<{
  backfilled: boolean;
  markedFailed: boolean;
  totalAmount: number | null;
  payLink: string | null;
}> {
  const outer =
    typeof statusRes.data === "object" && statusRes.data !== null
      ? (statusRes.data as {
          statusCode?: string;
          data?: Record<string, unknown>;
        })
      : undefined;

  if (markFailedIfMissing && outer?.statusCode === "-1") {
    await markInvoiceTerminal(ref, "FAILED");
    await logEvent(ref, "paga_request_failed", statusRes);
    return {
      backfilled: false,
      markedFailed: true,
      totalAmount: null,
      payLink: null,
    };
  }

  const inner = outer?.data;
  const nestedCode =
    typeof inner?.statusCode === "string" ? inner.statusCode : undefined;
  const paymentMethods = Array.isArray(inner?.paymentMethods)
    ? (inner.paymentMethods as Array<{
        name?: string;
        properties?: Record<string, string>;
      }>)
    : null;

  if (nestedCode !== "1" || !paymentMethods || paymentMethods.length === 0) {
    return {
      backfilled: false,
      markedFailed: false,
      totalAmount: null,
      payLink: null,
    };
  }

  const requestMoney = paymentMethods.find((m) => m.name === "REQUEST_MONEY");
  const payLink = requestMoney?.properties?.WebPaymentLink ?? null;
  const totalAmount =
    inner?.totalPaymentAmount != null ? Number(inner.totalPaymentAmount) : null;

  const updated = await sql`
    UPDATE invoices
    SET
      payment_methods = ${JSON.stringify(paymentMethods)}::jsonb,
      pay_link = COALESCE(${payLink}, pay_link),
      total_amount = COALESCE(${totalAmount}, total_amount)
    WHERE ref = ${ref} AND payment_methods IS NULL
    RETURNING ref
  `;

  if (updated.length > 0) {
    await logEvent(ref, "details_backfilled", {
      totalAmount,
      payLink,
      methodCount: paymentMethods.length,
    });
  }

  return {
    backfilled: updated.length > 0,
    markedFailed: false,
    totalAmount,
    payLink,
  };
}
