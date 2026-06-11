// Shared authorization for cron endpoints.
//
// Vercel Cron invokes these routes with `Authorization: Bearer <CRON_SECRET>`
// when CRON_SECRET is set. We reject any request that doesn't present it, so the
// endpoints can't be triggered by the public.

import { NextResponse } from "next/server";

export function authorizeCron(req: Request): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  // If no secret is configured, refuse rather than run unauthenticated.
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 });
  }

  const header = req.headers.get("authorization");
  if (header !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  return null; // authorized
}
