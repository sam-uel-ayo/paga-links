import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { logEvent } from "@/lib/reconcile";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ ref: string }> }
) {
  const { ref } = await params;

  const rows = await sql`
    SELECT detail
    FROM webhook_events
    WHERE ref = ${ref} AND step = 'callback_received'
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  `;

  const storedBody = rows[0]?.detail?.body;
  if (!storedBody) {
    return NextResponse.json(
      { error: "No recorded callback_received payload for this ref" },
      { status: 404 }
    );
  }

  const targetUrl = `${req.nextUrl.origin}/api/paga/callback`;
  const replayRes = await fetch(targetUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(storedBody),
  });

  const text = await replayRes.text();
  let responseData: unknown = text;
  try {
    responseData = JSON.parse(text);
  } catch {
    // keep raw text if non-JSON
  }

  await logEvent(ref, "replay_sent", {
    targetUrl,
    status: replayRes.status,
    response: responseData,
  });

  return NextResponse.json({
    replayed: true,
    status: replayRes.status,
    response: responseData,
  });
}
