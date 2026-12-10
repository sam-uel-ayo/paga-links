import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getStatus } from "@/lib/paga";
import {
  applyStatusOutcome,
  backfillFromStatus,
  logEvent,
  ReconcileInvoice,
} from "@/lib/reconcile";

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
) {
  const { ref } = await params;

  const rows = await sql`
    SELECT id, ref, amount, total_amount, status, payment_methods
    FROM invoices
    WHERE ref = ${ref}
  `;
  const invoice = rows[0] as
    | (ReconcileInvoice & { payment_methods?: unknown })
    | undefined;

  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  await logEvent(ref, "recheck_requested", { currentStatus: invoice.status });

  const statusRes = await getStatus(ref);
  await logEvent(ref, "status_checked", statusRes);

  if (invoice.status === "PENDING" && invoice.payment_methods === null) {
    await backfillFromStatus(ref, statusRes, true);
  }

  await applyStatusOutcome(invoice, statusRes);

  const [updated] = await sql`
    SELECT * FROM invoices WHERE ref = ${ref}
  `;

  return NextResponse.json({
    invoice: updated,
    statusResponse: statusRes,
  });
}
