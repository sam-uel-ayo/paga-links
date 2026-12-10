import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
) {
  const { ref } = await params;

  const rows = await sql`
    SELECT ref, item, amount, total_amount, status, payment_methods, pay_link, paga_txn_id, created_at, paid_at
    FROM invoices
    WHERE ref = ${ref}
  `;

  if (rows.length === 0) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  return NextResponse.json({ invoice: rows[0] });
}
