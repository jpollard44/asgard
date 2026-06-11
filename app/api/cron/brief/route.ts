// Cron endpoint: build + send the weekly paid brief (Phase 2 stub).

import { NextResponse } from "next/server";
import { authorizeCron } from "@/src/cron-auth";
import { buildAndSendBrief } from "@/src/pipeline/brief";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = authorizeCron(req);
  if (denied) return denied;

  try {
    const result = await buildAndSendBrief();
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
