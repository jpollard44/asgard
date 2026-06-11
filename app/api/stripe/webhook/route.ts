// Stripe webhook handler.
//
// Verifies the signature against STRIPE_WEBHOOK_SECRET, then keeps the
// `subscribers` table in sync with subscription lifecycle events:
//   - checkout.session.completed        -> link customer, upgrade to paid/active
//   - customer.subscription.updated     -> reflect status + current_period_end
//   - customer.subscription.deleted     -> downgrade to free/canceled
//
// The raw request body is required for signature verification, so we read it
// with req.text() and never parse it first.

import { NextResponse } from "next/server";
import Stripe from "stripe";
import { updateSubscriberByCustomerId } from "@/src/db";
import type { SubscriberStatus, SubscriberTier } from "@/src/types";

export const dynamic = "force-dynamic";

function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Missing STRIPE_SECRET_KEY");
  return new Stripe(key);
}

// Map a Stripe subscription status onto our coarser status enum.
function mapStatus(stripeStatus: string): SubscriberStatus {
  switch (stripeStatus) {
    case "active":
    case "trialing":
      return "active";
    case "past_due":
    case "unpaid":
      return "past_due";
    default:
      return "canceled";
  }
}

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "STRIPE_WEBHOOK_SECRET not set" }, { status: 503 });
  }

  const signature = req.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "missing signature" }, { status: 400 });
  }

  const raw = await req.text();

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(raw, signature, secret);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `signature verification failed: ${message}` }, {
      status: 400,
    });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const customerId = typeof session.customer === "string" ? session.customer : null;
        const subscriptionId =
          typeof session.subscription === "string" ? session.subscription : null;
        if (customerId) {
          await updateSubscriberByCustomerId(customerId, {
            tier: "paid" satisfies SubscriberTier,
            status: "active",
            active: true,
            stripe_subscription_id: subscriptionId,
          });
        }
        break;
      }

      case "customer.subscription.updated": {
        const sub = event.data.object as Stripe.Subscription;
        const customerId = typeof sub.customer === "string" ? sub.customer : null;
        if (customerId) {
          await updateSubscriberByCustomerId(customerId, {
            status: mapStatus(sub.status),
            tier: "paid" satisfies SubscriberTier,
            stripe_subscription_id: sub.id,
            current_period_end: new Date(sub.current_period_end * 1000).toISOString(),
          });
        }
        break;
      }

      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        const customerId = typeof sub.customer === "string" ? sub.customer : null;
        if (customerId) {
          await updateSubscriberByCustomerId(customerId, {
            tier: "free" satisfies SubscriberTier,
            status: "canceled",
            stripe_subscription_id: null,
          });
        }
        break;
      }

      default:
        // Ignore unrelated events.
        break;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
