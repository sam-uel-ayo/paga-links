import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";

export async function GET(req: NextRequest) {
  const ref = req.nextUrl.searchParams.get("ref")?.trim() || null;

  const events = ref
    ? await sql`
        SELECT *
        FROM webhook_events
        WHERE ref = ${ref}
        ORDER BY created_at DESC, id DESC
        LIMIT 100
      `
    : await sql`
        SELECT *
        FROM webhook_events
        ORDER BY created_at DESC, id DESC
        LIMIT 100
      `;

  return NextResponse.json({ events });
}
