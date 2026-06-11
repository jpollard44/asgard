// Subscription endpoint.
//
//   POST (form or JSON):
//     - { email, city? }                      -> create/reactivate a free sub
//     - { action: "unsubscribe", token }       -> deactivate by token
//   GET  ?action=unsubscribe&token=...          -> one-click unsubscribe (email)
//
// Free signups create a `free`/`active` subscriber with a fresh unsubscribe
// token. Paid upgrades happen via Stripe (see /api/stripe/webhook).

import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getSubscriberByEmail, setSubscriberActiveByToken, upsertSubscriber } from "@/src/db";
import { DEFAULT_CITY } from "@/src/types";

export const dynamic = "force-dynamic";

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// Parse either a posted HTML form or a JSON body into a plain record.
async function readBody(req: Request): Promise<Record<string, string>> {
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const json = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(json)) out[k] = String(v ?? "");
    return out;
  }
  const form = await req.formData();
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) out[k] = String(v);
  return out;
}

async function unsubscribe(token: string): Promise<NextResponse> {
  if (!token) {
    return NextResponse.json({ ok: false, error: "missing token" }, { status: 400 });
  }
  await setSubscriberActiveByToken(token, false);
  return NextResponse.json({ ok: true, unsubscribed: true });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get("action") === "unsubscribe") {
    return unsubscribe(url.searchParams.get("token") ?? "");
  }
  return NextResponse.json({ ok: false, error: "unsupported" }, { status: 400 });
}

export async function POST(req: Request) {
  const body = await readBody(req);

  if (body.action === "unsubscribe") {
    return unsubscribe(body.token ?? "");
  }

  const email = (body.email ?? "").trim().toLowerCase();
  const city = (body.city ?? DEFAULT_CITY).trim().toLowerCase();

  if (!isEmail(email)) {
    return NextResponse.json({ ok: false, error: "invalid email" }, { status: 400 });
  }

  try {
    // Reuse the existing unsubscribe token on re-subscribe so old links keep
    // working; otherwise mint a new one.
    const existing = await getSubscriberByEmail(email, city);
    const subscriber = await upsertSubscriber({
      email,
      city,
      name: null,
      keywords: existing?.keywords ?? [],
      active: true,
      tier: existing?.tier ?? "free",
      status: "active",
      stripe_customer_id: existing?.stripe_customer_id ?? null,
      stripe_subscription_id: existing?.stripe_subscription_id ?? null,
      current_period_end: existing?.current_period_end ?? null,
      unsubscribe_token: existing?.unsubscribe_token ?? randomUUID(),
    });

    return NextResponse.json({ ok: true, subscribed: true, tier: subscriber.tier });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
