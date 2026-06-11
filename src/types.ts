// Shared domain types for Asgard.
//
// These mirror the columns in supabase/schema.sql exactly. We keep them in
// plain TypeScript (no ORM, no generated client) so the database access in
// src/db.ts stays explicit and easy to read. Column names and nullability here
// are the source of truth that the SQL must match.
//
// Design notes:
//   - Tables use a surrogate bigint identity PK (`id`) plus the upstream
//     Legistar id (`legistar_id` / `legistar_item_id`), unique per city.
//   - Every city-scoped row carries an explicit `city` so the platform can
//     expand to other municipalities without a schema change.

// Default and (for now) only city.
export const DEFAULT_CITY = "corona";

// ── meetings ────────────────────────────────────────────────────────────────
export interface Meeting {
  id: number; // internal surrogate PK (bigint identity)
  legistar_id: number; // Legistar EventId
  city: string;
  title: string | null;
  date: string | null; // ISO timestamp of the meeting
  time: string | null; // e.g. "5:30 PM"
  body_name: string | null;
  location: string | null;
  agenda_status: string | null;
  minutes_status: string | null;
  agenda_url: string | null;
  minutes_url: string | null;
  insite_url: string | null;
  last_modified_utc: string | null; // Legistar EventLastModifiedUtc
  created_at?: string;
  updated_at?: string;
}

// Row shape for inserting/upserting a meeting (PK + timestamps omitted).
export type MeetingInput = Omit<Meeting, "id" | "created_at" | "updated_at">;

// ── agenda_items ────────────────────────────────────────────────────────────
export interface AgendaItem {
  id: number; // internal surrogate PK (bigint identity)
  meeting_id: number; // FK -> meetings.id
  legistar_item_id: number; // Legistar EventItemId
  city: string;
  title: string | null;
  agenda_number: string | null;
  action_text: string | null;
  mover: string | null;
  seconder: string | null;
  result: string | null; // vote result label, e.g. "Pass"
  vote_info: unknown | null; // jsonb: roll-call detail
  matter_file: string | null;
  matter_name: string | null;
  matter_type: string | null;
  matter_status: string | null;
  agenda_note: string | null;
  minutes_note: string | null;

  // Classification output (null until classify.ts runs).
  categories: string[] | null;
  significance: number | null; // 1..5
  addresses: string[] | null;
  summary: string | null;
  status: string | null; // matter/action status
  classified_at: string | null;

  created_at?: string;
  updated_at?: string;
}

// Fields written during ingest, before classification.
export interface AgendaItemInput {
  meeting_id: number;
  legistar_item_id: number;
  city: string;
  title: string | null;
  agenda_number: string | null;
  action_text: string | null;
  mover: string | null;
  seconder: string | null;
  result: string | null;
  vote_info: unknown | null;
  matter_file: string | null;
  matter_name: string | null;
  matter_type: string | null;
  matter_status: string | null;
  agenda_note: string | null;
  minutes_note: string | null;
}

// Fields written by the classifier.
export interface Classification {
  categories: string[];
  significance: number; // 1..5
  addresses: string[];
  summary: string;
  status: string;
}

// ── subscribers ─────────────────────────────────────────────────────────────
export type SubscriberTier = "free" | "paid";
export type SubscriberStatus = "active" | "past_due" | "canceled";

export interface Subscriber {
  id: string; // uuid
  email: string;
  city: string;
  name: string | null;
  keywords: string[]; // jsonb — watched terms / addresses
  active: boolean;
  tier: SubscriberTier;
  status: SubscriberStatus;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  current_period_end: string | null;
  unsubscribe_token: string; // opaque token used in unsubscribe links
  created_at?: string;
  updated_at?: string;
}

export type SubscriberInput = Omit<Subscriber, "id" | "created_at" | "updated_at">;

// ── sent_alerts ─────────────────────────────────────────────────────────────
export interface SentAlert {
  id?: string;
  subscriber_id: string;
  agenda_item_id: number;
  city: string;
  sent_at?: string;
}

// ── briefs ──────────────────────────────────────────────────────────────────
export interface Brief {
  id?: string; // uuid
  city: string;
  week: string; // ISO week key, e.g. "2026-W24" (used for archive URLs)
  week_start: string | null; // date
  week_end: string | null; // date
  title: string | null;
  summary: string | null;
  content_html: string | null;
  content_text: string | null;
  item_ids: number[]; // agenda_items.id included in the brief
  generated_at: string | null;
  published_at: string | null;
  created_at?: string;
}

// ── review_queue ────────────────────────────────────────────────────────────
export type ReviewStatus = "pending" | "approved" | "rejected";

export interface ReviewQueueEntry {
  id?: string; // uuid
  city: string;
  agenda_item_id: number | null; // item-level review (classification)
  brief_id: string | null; // brief-level review (approval)
  reason: string;
  status: ReviewStatus;
  payload: Record<string, unknown> | null;
  token?: string; // one-click reviewer link (DB default-generated)
  approved_at?: string | null; // set when a brief review is approved
  created_at?: string;
}
