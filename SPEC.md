# Asgard — Specification

A local-government intelligence platform for **Corona, California**. Asgard
ingests the city's public meeting data from Legistar, classifies each agenda
item with a language model, and turns it into plain-English briefs and alerts
that residents can subscribe to.

This document is the build spec. It is organized into phases; Phases 0 and 1
(infrastructure + scaffold) are implemented. Phases 2–3 (briefs, alerts) are
stubbed with the entry points and data model already in place.

---

## 1. Goals

- Make it trivial for a Corona resident to know what their city government is
  doing — every meeting, agenda item, and vote — without reading PDFs.
- Summarize each agenda item in plain English, tag it with categories and a
  significance score, and extract the addresses/locations it concerns.
- Deliver a **free weekly brief** (teaser) and a **paid weekly brief** (full),
  plus **paid alerts** for high-significance or user-watched items.
- Run cheaply and politely: stay under **$1 of Anthropic spend per ingest**, and
  never hammer the Legistar API.

## 2. Non-goals (for Phases 0–1)

- Multi-city support is designed for (every row has a `city` column) but only
  `corona` is wired up.
- The brief and alert *content generation* is Phase 2–3; Phase 1 ships stubs.
- No admin UI; the review queue is a table, surfaced later.

## 3. Architecture

```
Legistar Web API ──► src/legistar.ts ──► src/pipeline/ingest.ts ──► Supabase
                                              │                        ▲
                                              ▼                        │
                                       src/classify.ts (Claude Haiku) ─┘
                                              │
Supabase ──► Next.js (App Router) ──► public pages (archive, item permalinks)
   │
   └──► src/pipeline/brief.ts  ──► src/email.ts (Resend) ──► subscribers
   └──► src/pipeline/alerts.ts ──► src/email.ts (Resend) ──► subscribers
Stripe ──► /api/stripe/webhook ──► subscribers (tier/status sync)
```

- **Hosting:** Vercel (Next.js 14, App Router). Cron via `vercel.json`.
- **Data:** Supabase (Postgres). Accessed with `@supabase/supabase-js` only —
  **no ORM**. RLS on every table; the browser uses the anon key, all writes go
  through the service role.
- **LLM:** Anthropic `claude-haiku-4-5-20251001` for cheap extraction.
- **Email:** Resend, with CAN-SPAM footer + one-click `List-Unsubscribe`.
- **Payments:** Stripe Checkout + webhooks.

## 4. File structure

```
app/
  (marketing)/page.tsx        Landing page + free-brief signup form
  archive/page.tsx            Brief archive index
  archive/[week]/page.tsx     A single weekly brief (ISO week key)
  item/[id]/page.tsx          Agenda-item permalink
  account/page.tsx            Subscriber self-management (by token)
  api/
    cron/ingest/route.ts      Pull + classify (scheduled)
    cron/alerts/route.ts      Send alerts (scheduled, Phase 3 stub)
    cron/brief/route.ts       Build + send paid brief (scheduled, Phase 2 stub)
    cron/free-brief/route.ts  Build + send free brief (scheduled, Phase 2 stub)
    stripe/webhook/route.ts   Stripe subscription lifecycle sync
    subscribe/route.ts        Signup + unsubscribe
  layout.tsx, globals.css
src/
  legistar.ts                 Legistar Web API client (throttled, paged)
  classify.ts                 Claude Haiku extraction (budget-capped)
  db.ts                       Supabase CRUD (no ORM), city column everywhere
  email.ts                    Resend send + CAN-SPAM compliance
  types.ts                    Domain types — source of truth for the SQL
  cron-auth.ts                Bearer-token guard for cron routes
  pipeline/
    ingest.ts                 -14d..+30d pull, idempotent, polite, isolated
    brief.ts                  Weekly brief (Phase 2 stub) + ISO week helper
    alerts.ts                 Alerts (Phase 3 stub)
scripts/
  verify.ts                   Phase 0: confirm Legistar access (npm run verify)
  ingest.ts                   Manual ingest runner (npm run ingest)
supabase/
  schema.sql                  Tables, indexes, RLS policies
vercel.json                   Cron schedules
.env.example                  All environment variables (section 12)
```

## 5. Data sources — Legistar

- Base URL: `https://webapi.legistar.com/v1/corona/`
- **Events:** `GET events?$filter=EventDate ge datetime'…' and EventDate le
  datetime'…'&$orderby=EventDate&$top=N&$skip=M`
- **Event items:** `GET events/{id}/eventitems?AgendaNote=1&MinutesNote=1`
- **Politeness:** the client enforces a ≥ 500 ms gap between every request
  (`REQUEST_DELAY_MS = 600`).
- **Idempotency:** an event is only re-fetched when its `EventLastModifiedUtc`
  advances past the value we stored (`eventHasChanged`).
- **Isolation:** per-event and per-item failures are caught; one bad row never
  aborts the run.

## 6. Classification

- Model: `claude-haiku-4-5-20251001`.
- Output (strict JSON): `categories[]` (closed vocabulary), `significance` 1–5,
  `addresses[]`, `summary` (one plain sentence), `status`.
- **No fabrication:** the system prompt forbids inventing addresses or facts not
  present in the source text.
- **Skip-classified:** items with a non-null `classified_at` are never
  re-classified (idempotent).
- **Budget:** a running cost estimate stops the batch before it crosses
  **$1.00** per run. Per-item errors are routed to `review_queue` and the run
  continues.

## 7. Pipelines

- **ingest** (`src/pipeline/ingest.ts`): pull events in the window **−14 days to
  +30 days**, upsert changed meetings + their items, then classify everything
  unclassified. Idempotent and polite end-to-end.
- **brief** (Phase 2 stub): gather the week's classified items, rank by
  significance, compose HTML, upsert into `briefs`, email paid subscribers. A
  free/teaser variant emails the marketing list.
- **alerts** (Phase 3 stub): notify paid subscribers of high-significance or
  watched items, deduped via `sent_alerts`.

## 8. Database (see `supabase/schema.sql`)

Tables: `meetings`, `agenda_items`, `subscribers`, `sent_alerts`, `briefs`,
`review_queue`.

- `meetings` / `agenda_items` use a surrogate `bigint` identity PK plus the
  upstream Legistar id (`legistar_id` / `legistar_item_id`), **unique per city**.
- Every city-scoped table has an explicit `city` column (default `'corona'`).
- `subscribers` carries Stripe fields (`stripe_customer_id`,
  `stripe_subscription_id`, `current_period_end`) and an `unsubscribe_token`.
- **RLS** is enabled on all tables. The anon (browser) role may read only
  published briefs (after the publish delay) and significant agenda items
  (`significance >= 3`); everything else is service-role only.

## 9. Web app

Next.js 14 App Router, TypeScript **strict**, Tailwind, ESLint. Public pages are
`force-dynamic` and read through the service-role client. Routes are listed in
section 4.

## 10. Email & compliance

- Sent via Resend.
- Every message includes: a working unsubscribe link, an RFC 8058
  `List-Unsubscribe` + `List-Unsubscribe-Post` header (one-click), and a
  CAN-SPAM footer with a physical mailing address.

## 11. Payments

- Stripe Checkout creates the subscription; `/api/stripe/webhook` verifies the
  signature and syncs `subscribers`:
  - `checkout.session.completed` → link customer, set `tier=paid`, `active`.
  - `customer.subscription.updated` → map status, set `current_period_end`.
  - `customer.subscription.deleted` → downgrade to `free`/`canceled`.

## 12. Environment variables (`.env.example`)

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL (server). |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key — server only, bypasses RLS. |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase URL for the browser client. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Anon key — gated by RLS. |
| `ANTHROPIC_API_KEY` | Claude Haiku classification. |
| `RESEND_API_KEY` | Resend email delivery. |
| `EMAIL_FROM` | Verified sender address. |
| `MAILING_ADDRESS` | Physical address for the CAN-SPAM footer. |
| `APP_URL` | Public base URL for links in emails. |
| `CRON_SECRET` | Bearer token guarding `/api/cron/*`. |
| `STRIPE_SECRET_KEY` | Stripe API key. |
| `STRIPE_WEBHOOK_SECRET` | Verify `/api/stripe/webhook` signatures. |
| `STRIPE_PRICE_ID` | Paid plan price id. |

## 13. Scheduling (`vercel.json`)

Vercel Cron runs in **UTC**; the times below target Pacific.

| Path | Schedule (UTC) | Intent |
| --- | --- | --- |
| `/api/cron/ingest` | `0 */6 * * *` | Pull + classify every 6 hours. |
| `/api/cron/alerts` | `0 14-23 * * *` | Hourly during the PT day (Phase 3). |
| `/api/cron/brief` | `0 15 * * 1` | Mondays ~7–8 AM PT (Phase 2). |
| `/api/cron/free-brief` | `0 16 * * 4` | Thursdays ~8–9 AM PT (Phase 2). |

## 14. NPM scripts

| Script | Action |
| --- | --- |
| `npm run verify` | Phase 0 — confirm Legistar access, print 5 meetings. |
| `npm run ingest` | Run the ingest pipeline once locally. |
| `npm run dev` / `build` / `start` | Next.js dev / production build / serve. |
| `npm run lint` / `typecheck` | ESLint / `tsc --noEmit`. |

## 15. Key constraints

- TypeScript **strict** (plus `noUncheckedIndexedAccess`).
- **No ORMs** — `supabase-js` only.
- Boring, readable code; comments explain *why*, not *what*.
- **No fabricated data** — the classifier may not invent facts or addresses.
- **< $1 Anthropic spend per ingest**, enforced by a hard budget guard.
- A `city` column on every city-scoped table.

## 16. Status

- **Phase 0 — done.** `npm run verify` returns Corona meetings (HTTP 200).
- **Phase 1 — done.** App scaffolded; ingest + classify implemented; brief and
  alert pipelines stubbed with the data model and cron wiring in place.
- **Phase 2 — todo.** Brief generation + email.
- **Phase 3 — todo.** Alerts.
