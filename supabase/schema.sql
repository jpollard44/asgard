-- ────────────────────────────────────────────────────────────────────────────
-- Asgard schema (Supabase / Postgres)
--
-- Apply with:  psql "$DATABASE_URL" -f supabase/schema.sql
-- or paste into the Supabase SQL editor.
--
-- Design notes
--   * No ORM. The app talks to these tables through supabase-js (src/db.ts).
--     This file is the source of truth for the columns src/db.ts and
--     src/types.ts reference — the three stay in lock-step.
--   * meetings / agenda_items use a surrogate bigint identity PK (`id`) plus the
--     upstream Legistar id (`legistar_id` / `legistar_item_id`), unique per
--     city. src/db.ts upserts on (city, legistar_id) and reads back `id`.
--   * Every city-scoped table carries an explicit `city` column so the platform
--     can add municipalities without a migration. Default 'corona'.
--   * The service-role key (server-side only) bypasses RLS; cron jobs, the
--     ingest pipeline, and server-rendered pages use it. The anon key is gated
--     by the policies at the bottom of this file.
-- ────────────────────────────────────────────────────────────────────────────

create extension if not exists pgcrypto; -- for gen_random_uuid()

-- ── meetings ────────────────────────────────────────────────────────────────
create table if not exists meetings (
  id                bigint generated always as identity primary key,
  legistar_id       bigint      not null,         -- Legistar EventId
  city              text        not null default 'corona',
  title             text,
  date              timestamptz,
  time              text,                          -- e.g. "5:30 PM"
  body_name         text,
  location          text,
  agenda_status     text,
  minutes_status    text,
  agenda_url        text,
  minutes_url       text,
  insite_url        text,
  last_modified_utc timestamptz,                   -- Legistar EventLastModifiedUtc
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (city, legistar_id)
);

create index if not exists meetings_city_date_idx on meetings (city, date desc);

-- ── agenda_items ────────────────────────────────────────────────────────────
-- Classification columns (categories..status, classified_at) are null until
-- src/classify.ts runs; classified_at being non-null marks an item as done.
create table if not exists agenda_items (
  id               bigint generated always as identity primary key,
  meeting_id       bigint      not null references meetings (id) on delete cascade,
  legistar_item_id bigint      not null,          -- Legistar EventItemId
  city             text        not null default 'corona',
  title            text,
  agenda_number    text,
  action_text      text,
  mover            text,
  seconder         text,
  result           text,                           -- vote result label, e.g. "Pass"
  vote_info        jsonb,                          -- roll-call detail
  matter_file      text,
  matter_name      text,
  matter_type      text,
  matter_status    text,
  agenda_note      text,
  minutes_note     text,

  -- Classification output (Claude Haiku, see src/classify.ts).
  categories       jsonb,
  significance     int         check (significance between 1 and 5),
  addresses        jsonb,
  summary          text,
  status           text,
  classified_at    timestamptz,

  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (city, legistar_item_id)
);

create index if not exists agenda_items_meeting_idx      on agenda_items (meeting_id);
create index if not exists agenda_items_significance_idx on agenda_items (city, significance);
-- Fast lookup of not-yet-classified rows during ingest.
create index if not exists agenda_items_unclassified_idx
  on agenda_items (city) where classified_at is null;

-- ── subscribers ─────────────────────────────────────────────────────────────
create table if not exists subscribers (
  id                     uuid        primary key default gen_random_uuid(),
  email                  text        not null,
  city                   text        not null default 'corona',
  name                   text,
  keywords               jsonb       not null default '[]'::jsonb,  -- watched terms/addresses
  active                 boolean     not null default true,
  tier                   text        not null default 'free'
                                     check (tier in ('free', 'paid')),
  status                 text        not null default 'active'
                                     check (status in ('active', 'past_due', 'canceled')),
  -- Capability token embedded in unsubscribe links (unguessable). See email.ts.
  unsubscribe_token      text        not null default gen_random_uuid()::text,
  stripe_customer_id     text,
  stripe_subscription_id text,
  current_period_end     timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (email, city)
);

create index if not exists subscribers_token_idx    on subscribers (unsubscribe_token);
create index if not exists subscribers_customer_idx on subscribers (stripe_customer_id);

-- ── sent_alerts (dedupe: never alert the same item to the same subscriber) ───
create table if not exists sent_alerts (
  id             uuid        primary key default gen_random_uuid(),
  subscriber_id  uuid        not null references subscribers (id) on delete cascade,
  agenda_item_id bigint      not null references agenda_items (id) on delete cascade,
  city           text        not null default 'corona',
  sent_at        timestamptz not null default now(),
  unique (subscriber_id, agenda_item_id)
);

-- ── briefs ──────────────────────────────────────────────────────────────────
-- One row per ISO week per city. The public archive (anon role) sees a brief
-- only after the 3-day publish delay has elapsed (see RLS below); paid
-- subscribers receive it immediately by email.
create table if not exists briefs (
  id           uuid        primary key default gen_random_uuid(),
  city         text        not null default 'corona',
  week         text        not null,              -- ISO week key, e.g. "2026-W24"
  week_start   date,
  week_end     date,
  title        text,
  summary      text,
  content_html text,
  content_text text,
  item_ids     jsonb       not null default '[]'::jsonb,  -- agenda_items.id in the brief
  generated_at timestamptz,
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (city, week)
);

create index if not exists briefs_city_week_idx on briefs (city, week desc);

-- ── review_queue (items/briefs needing a human look — low confidence, errors,
--     or brief approval before publish) ─────────────────────────────────────
create table if not exists review_queue (
  id             uuid        primary key default gen_random_uuid(),
  city           text        not null default 'corona',
  agenda_item_id bigint      references agenda_items (id) on delete cascade,
  brief_id       uuid        references briefs (id) on delete cascade,
  reason         text        not null default '',
  status         text        not null default 'pending'
                             check (status in ('pending', 'approved', 'rejected')),
  payload        jsonb,
  -- token + approved_at let a reviewer act on an entry via a one-click link.
  token          text        not null default gen_random_uuid()::text,
  approved_at    timestamptz,
  created_at     timestamptz not null default now()
);

create index if not exists review_queue_token_idx   on review_queue (token);
create index if not exists review_queue_pending_idx on review_queue (city) where status = 'pending';

-- ────────────────────────────────────────────────────────────────────────────
-- Row Level Security
--
-- Enable RLS on every table (default-deny). The service-role key bypasses RLS,
-- so server-side ingest/cron/db code is unaffected. We then open exactly two
-- doors for the anonymous (public) role:
--   1. Published briefs — those whose 3-day publish delay has elapsed.
--   2. Agenda items the platform considers significant (significance >= 3).
-- ────────────────────────────────────────────────────────────────────────────
alter table meetings     enable row level security;
alter table agenda_items enable row level security;
alter table subscribers  enable row level security;
alter table sent_alerts  enable row level security;
alter table briefs       enable row level security;
alter table review_queue enable row level security;

-- 1. anon may read a brief only after its 3-day publish delay has elapsed.
drop policy if exists "anon read delayed briefs" on briefs;
create policy "anon read delayed briefs"
  on briefs for select
  to anon
  using (created_at <= now() - interval '3 days');

-- 2. anon may read significant agenda items (significance >= 3). Unclassified
--    items have null significance and are therefore hidden.
drop policy if exists "anon read significant items" on agenda_items;
create policy "anon read significant items"
  on agenda_items for select
  to anon
  using (significance >= 3);

-- No anon policies on meetings / subscribers / sent_alerts / review_queue:
-- RLS is enabled, so anon access to them is denied by default. Server-rendered
-- public pages that need this data read through the service-role client.
