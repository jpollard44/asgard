// Alerts pipeline (Phase 3 — stub).
//
// Alerts notify paid subscribers when a high-significance item, or an item
// matching their saved interests (categories / watched addresses), appears.
// For Phase 1 this is a stub: it establishes the entry point and result shape
// so the cron route compiles. The real fan-out (dedup via sent_alerts, polite
// per-recipient sends) lands in Phase 3.

import { DEFAULT_CITY } from "../types";

export interface AlertsResult {
  city: string;
  alertsSent: number;
  note: string;
}

export async function runAlerts(
  _now: Date = new Date(),
  city: string = DEFAULT_CITY,
): Promise<AlertsResult> {
  return {
    city,
    alertsSent: 0,
    note: "alerts pipeline not yet implemented (Phase 3)",
  };
}
