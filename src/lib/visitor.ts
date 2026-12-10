import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const VISITOR_COOKIE = "visitor_id";

export function getOrCreateVisitorId(req: NextRequest): {
  visitorId: string;
  isNew: boolean;
} {
  const existing = req.cookies.get(VISITOR_COOKIE)?.value?.trim();
  if (existing) {
    return { visitorId: existing, isNew: false };
  }
  return { visitorId: crypto.randomUUID(), isNew: true };
}

export function attachVisitorCookie(
  res: NextResponse,
  visitorId: string,
  isNew: boolean
): NextResponse {
  if (!isNew) return res;
  res.cookies.set(VISITOR_COOKIE, visitorId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
