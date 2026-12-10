import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getStatus } from "@/lib/paga";
import {
  applyStatusOutcome,
  logEvent,
  ReconcileInvoice,
} from "@/lib/reconcile";

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
) {
  const { ref } = await params;

  const rows = await sql`
    SELECT id, ref, amount, total_amount, status
    FROM invoices
    WHERE ref = ${ref}
  `;
  const invoice = rows[0] as ReconcileInvoice | undefined;

  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  await logEvent(ref, "recheck_requested", { currentStatus: invoice.status });

  const statusRes = await getStatus(ref);
  await logEvent(ref, "status_checked", statusRes);

  await applyStatusOutcome(invoice, statusRes);

  const [updated] = await sql`
    SELECT * FROM invoices WHERE ref = ${ref}
  `;

  return NextResponse.json({
    invoice: updated,
    statusResponse: statusRes,
  });
}
