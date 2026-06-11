// Database access layer — supabase-js only, no ORM.
//
// Every function takes/returns the plain domain types from src/types.ts and
// writes an explicit `city` column on every city-scoped row. We use the
// service-role key because all callers are server-side (cron jobs, scripts, API
// routes); the service role bypasses RLS, while the anon key (used by the
// browser) is constrained by the policies in supabase/schema.sql.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_CITY,
  type AgendaItem,
  type AgendaItemInput,
  type Brief,
  type Classification,
  type MeetingInput,
  type ReviewQueueEntry,
  type SentAlert,
  type Subscriber,
} from "./types";

let cached: SupabaseClient | null = null;

// Lazily construct a service-role client. Throws clearly if env is missing so
// scripts fail fast instead of making malformed requests.
export function getClient(): SupabaseClient {
  if (cached) return cached;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.",
    );
  }

  cached = createClient(url, key, {
    auth: { persistSession: false },
  });
  return cached;
}

// ---------------------------------------------------------------------------
// Meetings.
// ---------------------------------------------------------------------------

// Upsert a meeting on (city, legistar_id) and return its surrogate id so agenda
// items can reference it.
export async function upsertMeeting(meeting: MeetingInput): Promise<number> {
  const { data, error } = await getClient()
    .from("meetings")
    .upsert(
      { ...meeting, updated_at: new Date().toISOString() },
      { onConflict: "city,legistar_id" },
    )
    .select("id")
    .single();
  if (error) throw new Error(`upsertMeeting(${meeting.legistar_id}): ${error.message}`);
  return (data as { id: number }).id;
}

// Returns a map of legistar_id -> last_modified_utc, used by ingest to decide
// which events actually changed without fetching each row individually.
export async function getKnownMeetingVersions(
  legistarIds: number[],
  city: string = DEFAULT_CITY,
): Promise<Map<number, string | null>> {
  const map = new Map<number, string | null>();
  if (legistarIds.length === 0) return map;

  const { data, error } = await getClient()
    .from("meetings")
    .select("legistar_id, last_modified_utc")
    .eq("city", city)
    .in("legistar_id", legistarIds);
  if (error) throw new Error(`getKnownMeetingVersions: ${error.message}`);

  for (const row of (data ?? []) as { legistar_id: number; last_modified_utc: string | null }[]) {
    map.set(row.legistar_id, row.last_modified_utc);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Agenda items.
// ---------------------------------------------------------------------------

export async function upsertAgendaItem(item: AgendaItemInput): Promise<void> {
  const { error } = await getClient()
    .from("agenda_items")
    .upsert(
      { ...item, updated_at: new Date().toISOString() },
      { onConflict: "city,legistar_item_id" },
    );
  if (error) throw new Error(`upsertAgendaItem(${item.legistar_item_id}): ${error.message}`);
}

// Persist classification fields for an already-stored item, stamping
// classified_at so the item is never re-classified.
export async function saveClassification(
  id: number,
  c: Classification,
): Promise<void> {
  const { error } = await getClient()
    .from("agenda_items")
    .update({
      categories: c.categories,
      significance: c.significance,
      addresses: c.addresses,
      summary: c.summary,
      status: c.status,
      classified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) throw new Error(`saveClassification(${id}): ${error.message}`);
}

export async function getUnclassifiedItems(
  city: string = DEFAULT_CITY,
  limit = 200,
): Promise<AgendaItem[]> {
  const { data, error } = await getClient()
    .from("agenda_items")
    .select("*")
    .eq("city", city)
    .is("classified_at", null)
    .limit(limit);
  if (error) throw new Error(`getUnclassifiedItems: ${error.message}`);
  return (data ?? []) as AgendaItem[];
}

export async function getItem(
  id: number,
  city: string = DEFAULT_CITY,
): Promise<AgendaItem | null> {
  const { data, error } = await getClient()
    .from("agenda_items")
    .select("*")
    .eq("id", id)
    .eq("city", city)
    .maybeSingle();
  if (error) throw new Error(`getItem(${id}): ${error.message}`);
  return (data as AgendaItem | null) ?? null;
}

export async function getItemsForMeeting(
  meetingId: number,
  city: string = DEFAULT_CITY,
): Promise<AgendaItem[]> {
  const { data, error } = await getClient()
    .from("agenda_items")
    .select("*")
    .eq("meeting_id", meetingId)
    .eq("city", city)
    .order("agenda_number", { ascending: true });
  if (error) throw new Error(`getItemsForMeeting(${meetingId}): ${error.message}`);
  return (data ?? []) as AgendaItem[];
}

// ---------------------------------------------------------------------------
// Subscribers.
// ---------------------------------------------------------------------------

export async function getSubscriberByEmail(
  email: string,
  city: string = DEFAULT_CITY,
): Promise<Subscriber | null> {
  const { data, error } = await getClient()
    .from("subscribers")
    .select("*")
    .eq("email", email.toLowerCase())
    .eq("city", city)
    .maybeSingle();
  if (error) throw new Error(`getSubscriberByEmail: ${error.message}`);
  return (data as Subscriber | null) ?? null;
}

export async function getSubscriberByToken(token: string): Promise<Subscriber | null> {
  const { data, error } = await getClient()
    .from("subscribers")
    .select("*")
    .eq("unsubscribe_token", token)
    .maybeSingle();
  if (error) throw new Error(`getSubscriberByToken: ${error.message}`);
  return (data as Subscriber | null) ?? null;
}

// Insert or update a subscriber by (email, city). Returns the row.
export async function upsertSubscriber(
  sub: Omit<Subscriber, "id" | "created_at" | "updated_at"> & { id?: string },
): Promise<Subscriber> {
  const { data, error } = await getClient()
    .from("subscribers")
    .upsert(
      { ...sub, email: sub.email.toLowerCase(), updated_at: new Date().toISOString() },
      { onConflict: "email,city" },
    )
    .select("*")
    .single();
  if (error) throw new Error(`upsertSubscriber(${sub.email}): ${error.message}`);
  return data as Subscriber;
}

export async function updateSubscriberByCustomerId(
  stripeCustomerId: string,
  fields: Partial<Subscriber>,
): Promise<void> {
  const { error } = await getClient()
    .from("subscribers")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq("stripe_customer_id", stripeCustomerId);
  if (error) throw new Error(`updateSubscriberByCustomerId: ${error.message}`);
}

export async function setSubscriberActiveByToken(
  token: string,
  active: boolean,
): Promise<void> {
  const { error } = await getClient()
    .from("subscribers")
    .update({ active, updated_at: new Date().toISOString() })
    .eq("unsubscribe_token", token);
  if (error) throw new Error(`setSubscriberActiveByToken: ${error.message}`);
}

export async function listActiveSubscribers(
  tier: Subscriber["tier"] | null,
  city: string = DEFAULT_CITY,
): Promise<Subscriber[]> {
  let query = getClient()
    .from("subscribers")
    .select("*")
    .eq("city", city)
    .eq("active", true)
    .eq("status", "active");
  if (tier) query = query.eq("tier", tier);

  const { data, error } = await query;
  if (error) throw new Error(`listActiveSubscribers: ${error.message}`);
  return (data ?? []) as Subscriber[];
}

// ---------------------------------------------------------------------------
// Sent alerts (dedup ledger for the alerts pipeline).
// ---------------------------------------------------------------------------

export async function wasAlertSent(
  subscriberId: string,
  agendaItemId: number,
): Promise<boolean> {
  const { data, error } = await getClient()
    .from("sent_alerts")
    .select("id")
    .eq("subscriber_id", subscriberId)
    .eq("agenda_item_id", agendaItemId)
    .maybeSingle();
  if (error) throw new Error(`wasAlertSent: ${error.message}`);
  return data !== null;
}

export async function recordSentAlert(alert: SentAlert): Promise<void> {
  const { error } = await getClient().from("sent_alerts").insert(alert);
  if (error) throw new Error(`recordSentAlert: ${error.message}`);
}

// ---------------------------------------------------------------------------
// Briefs.
// ---------------------------------------------------------------------------

export async function upsertBrief(brief: Brief): Promise<void> {
  const { error } = await getClient()
    .from("briefs")
    .upsert(brief, { onConflict: "city,week" });
  if (error) throw new Error(`upsertBrief(${brief.week}): ${error.message}`);
}

export async function getBrief(
  week: string,
  city: string = DEFAULT_CITY,
): Promise<Brief | null> {
  const { data, error } = await getClient()
    .from("briefs")
    .select("*")
    .eq("week", week)
    .eq("city", city)
    .maybeSingle();
  if (error) throw new Error(`getBrief(${week}): ${error.message}`);
  return (data as Brief | null) ?? null;
}

export async function listBriefs(
  city: string = DEFAULT_CITY,
  limit = 52,
): Promise<Brief[]> {
  const { data, error } = await getClient()
    .from("briefs")
    .select("*")
    .eq("city", city)
    .order("week", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`listBriefs: ${error.message}`);
  return (data ?? []) as Brief[];
}

// ---------------------------------------------------------------------------
// Review queue (items/briefs that need a human look).
// ---------------------------------------------------------------------------

export async function enqueueReview(entry: ReviewQueueEntry): Promise<void> {
  const { error } = await getClient().from("review_queue").insert(entry);
  if (error) throw new Error(`enqueueReview: ${error.message}`);
}
