// Brief pipeline (Phase 2 — stub).
//
// The weekly brief will summarize the most significant agenda items for a given
// ISO week into a single email + archived web page. For Phase 1 this is a stub
// that defines the shape and computes the week key, so cron wiring and types are
// in place; the real generation lands in Phase 2.

import { DEFAULT_CITY } from "../types";

export interface BuildBriefResult {
  city: string;
  week: string;
  generated: boolean;
  note: string;
}

// ISO-8601 week key, e.g. "2026-W24". Pure (takes the date in) so it is easy to
// test and never depends on a hidden clock.
export function isoWeekKey(date: Date): string {
  // Copy and shift to Thursday of the current week (ISO weeks belong to the
  // year of their Thursday).
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7; // Sunday = 7
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

// Phase 2 will: gather the week's classified items, rank by significance,
// compose HTML, upsert into `briefs`, and send to paid subscribers.
export async function buildAndSendBrief(
  now: Date = new Date(),
  city: string = DEFAULT_CITY,
): Promise<BuildBriefResult> {
  const week = isoWeekKey(now);
  return {
    city,
    week,
    generated: false,
    note: "brief pipeline not yet implemented (Phase 2)",
  };
}

// Phase 2: a free/teaser brief for the marketing list.
export async function buildAndSendFreeBrief(
  now: Date = new Date(),
  city: string = DEFAULT_CITY,
): Promise<BuildBriefResult> {
  const week = isoWeekKey(now);
  return {
    city,
    week,
    generated: false,
    note: "free-brief pipeline not yet implemented (Phase 2)",
  };
}
