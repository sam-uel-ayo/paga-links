import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getStatus, PagaCallbackBody, verifyCallbackHash } from "@/lib/paga";
import {
  applyCallbackOutcome,
  logEvent,
  ReconcileInvoice,
} from "@/lib/reconcile";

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

    if (ip !== "51.136.123.148") {
      await logEvent(ref, "callback_ip_unexpected", {
        ip,
        expected: "51.136.123.148",
      });
    }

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

    const rows = await sql`
      SELECT id, ref, amount, total_amount, status
      FROM invoices
      WHERE ref = ${ref}
    `;
    const invoice = rows[0] as ReconcileInvoice | undefined;

    if (!invoice) {
      await logEvent(ref, "unknown_ref", { externalReferenceNumber: ref });
      return ok();
    }

    await applyCallbackOutcome(invoice, body);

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
