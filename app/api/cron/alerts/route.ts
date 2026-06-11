// Cron endpoint: run the alerts pipeline (Phase 3 stub). Scheduled in vercel.json.

import { NextResponse } from "next/server";
import { authorizeCron } from "@/src/cron-auth";
import { runAlerts } from "@/src/pipeline/alerts";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = authorizeCron(req);
  if (denied) return denied;

  try {
    const result = await runAlerts();
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
