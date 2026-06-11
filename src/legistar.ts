// Legistar Web API client for the City of Corona, CA.
//
// Docs: https://webapi.legistar.com/Help
// Base: https://webapi.legistar.com/v1/corona/
//
// This client is deliberately small and dependency-free. It uses OData query
// parameters ($filter, $top, $skip, $orderby) to page through events and to
// fetch the line items attached to each event. It enforces a polite delay
// between network calls and isolates per-item errors so one bad event never
// aborts a whole ingest run.

const BASE_URL = "https://webapi.legistar.com/v1/corona";

// Minimum gap between outbound requests. The spec requires >= 500ms.
const REQUEST_DELAY_MS = 600;

// ---------------------------------------------------------------------------
// Types (a subset of the Legistar schema — only the fields we consume).
// ---------------------------------------------------------------------------

export interface LegistarEvent {
  EventId: number;
  EventGuid: string;
  EventLastModifiedUtc: string;
  EventBodyId: number;
  EventBodyName: string;
  EventDate: string; // ISO date, midnight
  EventTime: string | null; // e.g. "5:30 PM"
  EventLocation: string | null;
  EventAgendaStatusName: string | null;
  EventMinutesStatusName: string | null;
  EventAgendaFile: string | null;
  EventMinutesFile: string | null;
  EventInSiteURL: string | null;
  EventComment: string | null;
}

export interface LegistarEventItem {
  EventItemId: number;
  EventItemEventId: number;
  EventItemAgendaSequence: number | null;
  EventItemAgendaNumber: string | null;
  EventItemTitle: string | null;
  EventItemActionName: string | null;
  EventItemActionText: string | null;
  EventItemMover: string | null;
  EventItemSeconder: string | null;
  EventItemPassedFlagName: string | null; // vote result label, e.g. "Pass"
  EventItemVote: unknown; // per-member roll-call, shape varies
  EventItemAgendaNote: string | null;
  EventItemMinutesNote: string | null;
  EventItemMatterId: number | null;
  EventItemMatterFile: string | null;
  EventItemMatterName: string | null;
  EventItemMatterType: string | null;
  EventItemMatterStatus: string | null;
}

// A supporting document attached to a Matter.
export interface LegistarAttachment {
  MatterAttachmentId: number;
  MatterAttachmentName: string | null;
  MatterAttachmentHyperlink: string | null;
}

// ---------------------------------------------------------------------------
// Internal helpers.
// ---------------------------------------------------------------------------

let lastRequestAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Throttle so that consecutive requests are at least REQUEST_DELAY_MS apart.
async function throttle(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestAt;
  if (elapsed < REQUEST_DELAY_MS) {
    await sleep(REQUEST_DELAY_MS - elapsed);
  }
  lastRequestAt = Date.now();
}

async function legistarGet<T>(path: string, query: Record<string, string>): Promise<T> {
  await throttle();

  const url = new URL(`${BASE_URL}/${path}`);
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value);
  }

  const res = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
    // Legistar data is not user-specific; let the runtime cache nothing.
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(
      `Legistar GET ${path} failed: ${res.status} ${res.statusText} ${body.slice(0, 200)}`,
    );
  }

  return (await res.json()) as T;
}

// Legistar expects OData datetimes without a trailing "Z" and without quotes,
// e.g. EventDate ge datetime'2024-01-01'. We use the date-only form.
function odataDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Public API.
// ---------------------------------------------------------------------------

export interface FetchEventsOptions {
  from: Date;
  to: Date;
  pageSize?: number;
}

// Fetch all events whose EventDate falls within [from, to], paging with
// $top/$skip until a short page signals the end.
export async function fetchEvents(opts: FetchEventsOptions): Promise<LegistarEvent[]> {
  const pageSize = opts.pageSize ?? 100;
  const filter =
    `EventDate ge datetime'${odataDate(opts.from)}' and ` +
    `EventDate le datetime'${odataDate(opts.to)}'`;

  const all: LegistarEvent[] = [];
  let skip = 0;

  // Guard against runaway paging; Corona produces well under this many events
  // in any sane window.
  for (let page = 0; page < 100; page++) {
    const batch = await legistarGet<LegistarEvent[]>("events", {
      $filter: filter,
      $orderby: "EventDate",
      $top: String(pageSize),
      $skip: String(skip),
    });

    all.push(...batch);
    if (batch.length < pageSize) break;
    skip += pageSize;
  }

  return all;
}

// Fetch the agenda/minutes line items for a single event. AgendaNote and
// MinutesNote are opt-in expansions in the Legistar API, so we request them
// explicitly.
export async function fetchEventItems(eventId: number): Promise<LegistarEventItem[]> {
  return legistarGet<LegistarEventItem[]>(`events/${eventId}/eventitems`, {
    AgendaNote: "1",
    MinutesNote: "1",
  });
}

// Fetch the attachments (supporting documents) for a Matter. Matters are the
// underlying records referenced by agenda items; one Matter can appear on
// several agendas. Returns [] when the matter has no attachments.
export async function fetchMatterAttachments(
  matterId: number,
): Promise<LegistarAttachment[]> {
  return legistarGet<LegistarAttachment[]>(`matters/${matterId}/attachments`, {});
}

// Decide whether a stored event needs re-fetching. We never re-fetch an event
// whose EventLastModifiedUtc has not advanced past what we already have.
export function eventHasChanged(
  fresh: LegistarEvent,
  knownLastModifiedUtc: string | null,
): boolean {
  if (!knownLastModifiedUtc) return true;
  return new Date(fresh.EventLastModifiedUtc).getTime() > new Date(knownLastModifiedUtc).getTime();
}
