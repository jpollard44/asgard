// Cron endpoint: run the ingest pipeline. Scheduled in vercel.json.

import { NextResponse } from "next/server";
import { authorizeCron } from "@/src/cron-auth";
import { runIngest } from "@/src/pipeline/ingest";

// Ingest fetches many Legistar pages with deliberate delays, so give it room.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = authorizeCron(req);
  if (denied) return denied;

  try {
    const result = await runIngest();
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
