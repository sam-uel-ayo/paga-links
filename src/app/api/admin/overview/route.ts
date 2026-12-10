import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { attachVisitorCookie, getOrCreateVisitorId } from "@/lib/visitor";

export async function GET(req: NextRequest) {
  const { visitorId, isNew } = getOrCreateVisitorId(req);
  const ref = req.nextUrl.searchParams.get("ref")?.trim() || null;

  const invoices = await sql`
    SELECT ref, item, amount, total_amount, customer_phone, customer_email, status, paga_txn_id, pay_link, created_at, paid_at, visitor_id
    FROM invoices
    WHERE visitor_id = ${visitorId}
    ORDER BY created_at DESC, id DESC
    LIMIT 50
  `;

  const events = ref
    ? await sql`
        SELECT e.id, e.ref, e.step, e.detail, e.created_at
        FROM webhook_events e
        INNER JOIN invoices i ON i.ref = e.ref
        WHERE i.visitor_id = ${visitorId}
          AND e.ref = ${ref}
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT 150
      `
    : await sql`
        SELECT e.id, e.ref, e.step, e.detail, e.created_at
        FROM webhook_events e
        INNER JOIN invoices i ON i.ref = e.ref
        WHERE i.visitor_id = ${visitorId}
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT 150
      `;

  const res = NextResponse.json({ invoices, events });
  return attachVisitorCookie(res, visitorId, isNew);
}
