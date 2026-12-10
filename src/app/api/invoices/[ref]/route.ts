import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { getStatus } from "@/lib/paga";
import { backfillFromStatus } from "@/lib/reconcile";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
) {
  const { ref } = await params;

  let rows = await sql`
    SELECT ref, item, amount, total_amount, status, payment_methods, pay_link, paga_txn_id, created_at, paid_at
    FROM invoices
    WHERE ref = ${ref}
  `;

  if (rows.length === 0) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const invoice = rows[0];
  if (invoice.status === "PENDING" && invoice.payment_methods === null) {
    try {
      const statusRes = await getStatus(ref);
      const isOlderThan60s =
        Date.now() - new Date(invoice.created_at).getTime() > 60_000;
      const { backfilled, markedFailed } = await backfillFromStatus(
        ref,
        statusRes,
        isOlderThan60s
      );
      if (backfilled || markedFailed) {
        rows = await sql`
          SELECT ref, item, amount, total_amount, status, payment_methods, pay_link, paga_txn_id, created_at, paid_at
          FROM invoices
          WHERE ref = ${ref}
        `;
      }
    } catch {
      // Keep returning current row so pay-page polling retries on the next tick
    }
  }

  return NextResponse.json({ invoice: rows[0] });
}
