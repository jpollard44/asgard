# Asgard

Local-government intelligence for **Corona, California**. Asgard ingests the
city's public meeting data from Legistar, classifies each agenda item with
Claude Haiku, and turns it into plain-English briefs and alerts.

See [`SPEC.md`](./SPEC.md) for the full specification.

## Quick start

```bash
npm install
cp .env.example .env.local   # fill in your keys

npm run verify   # Phase 0 — confirm Legistar access (no keys needed)
npm run dev      # run the web app at http://localhost:3000
npm run ingest   # pull + classify Corona meetings (needs Supabase + Anthropic keys)
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run verify` | Fetch and print 5 Corona meetings from Legistar. |
| `npm run ingest` | Run the ingest pipeline once (−14d…+30d, idempotent). |
| `npm run dev` / `build` / `start` | Next.js dev / build / serve. |
| `npm run lint` / `typecheck` | ESLint / `tsc --noEmit`. |

## Layout

- `app/` — Next.js 14 App Router pages and API routes.
- `src/` — Legistar client, classifier, Supabase access, email, pipelines.
- `supabase/schema.sql` — tables, indexes, RLS policies.
- `scripts/` — `verify` and `ingest` runners.

## Stack

Next.js 14 · TypeScript (strict) · Tailwind · Supabase (no ORM) ·
Anthropic Claude Haiku · Resend · Stripe · Vercel Cron.
