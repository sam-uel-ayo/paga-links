import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { attachVisitorCookie, getOrCreateVisitorId } from "@/lib/visitor";

export async function GET(req: NextRequest) {
  const { visitorId, isNew } = getOrCreateVisitorId(req);
  const ref = req.nextUrl.searchParams.get("ref")?.trim() || null;

  const events = ref
    ? await sql`
        SELECT e.*
        FROM webhook_events e
        INNER JOIN invoices i ON i.ref = e.ref
        WHERE i.visitor_id = ${visitorId}
          AND e.ref = ${ref}
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT 100
      `
    : await sql`
        SELECT e.*
        FROM webhook_events e
        INNER JOIN invoices i ON i.ref = e.ref
        WHERE i.visitor_id = ${visitorId}
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT 100
      `;

  const res = NextResponse.json({ events });
  return attachVisitorCookie(res, visitorId, isNew);
}
