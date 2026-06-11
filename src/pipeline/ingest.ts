// Ingest pipeline: pull recent Corona meetings from Legistar, store new/changed
// meetings and their agenda items, then classify anything not yet classified.
//
// Properties:
//   - Window: 14 days back to 30 days ahead of "now".
//   - Idempotent: meetings are skipped unless EventLastModifiedUtc advanced;
//     already-classified items are skipped by classifyItems().
//   - Polite: src/legistar.ts throttles every request to >= 500ms apart.
//   - Per-item error isolation: a single bad event or item never aborts the run.

import {
  eventHasChanged,
  fetchEventItems,
  fetchEvents,
  type LegistarEvent,
  type LegistarEventItem,
} from "../legistar";
import {
  getKnownMeetingVersions,
  getUnclassifiedItems,
  upsertAgendaItem,
  upsertMeeting,
} from "../db";
import { classifyItems } from "../classify";
import {
  DEFAULT_CITY,
  type AgendaItemInput,
  type MeetingInput,
} from "../types";

const DAYS_BACK = 14;
const DAYS_AHEAD = 30;

function windowFrom(now: Date): Date {
  const d = new Date(now);
  d.setDate(d.getDate() - DAYS_BACK);
  return d;
}

function windowTo(now: Date): Date {
  const d = new Date(now);
  d.setDate(d.getDate() + DAYS_AHEAD);
  return d;
}

function toMeeting(ev: LegistarEvent, city: string): MeetingInput {
  return {
    legistar_id: ev.EventId,
    city,
    title: ev.EventBodyName,
    date: ev.EventDate,
    time: ev.EventTime,
    body_name: ev.EventBodyName,
    location: ev.EventLocation,
    agenda_status: ev.EventAgendaStatusName,
    minutes_status: ev.EventMinutesStatusName,
    agenda_url: ev.EventAgendaFile,
    minutes_url: ev.EventMinutesFile,
    insite_url: ev.EventInSiteURL,
    last_modified_utc: ev.EventLastModifiedUtc,
  };
}

function toAgendaItem(
  it: LegistarEventItem,
  meetingId: number,
  city: string,
): AgendaItemInput {
  return {
    meeting_id: meetingId,
    legistar_item_id: it.EventItemId,
    city,
    title: it.EventItemTitle,
    agenda_number: it.EventItemAgendaNumber,
    action_text: it.EventItemActionText,
    mover: it.EventItemMover,
    seconder: it.EventItemSeconder,
    result: it.EventItemPassedFlagName,
    vote_info: it.EventItemVote ?? null,
    matter_file: it.EventItemMatterFile,
    matter_name: it.EventItemMatterName,
    matter_type: it.EventItemMatterType,
    matter_status: it.EventItemMatterStatus,
    agenda_note: it.EventItemAgendaNote,
    minutes_note: it.EventItemMinutesNote,
  };
}

export interface IngestResult {
  city: string;
  eventsFetched: number;
  meetingsChanged: number;
  itemsUpserted: number;
  itemErrors: number;
  classified: number;
  classifyFailed: number;
  estimatedClassifyCostUsd: number;
}

export async function runIngest(
  now: Date = new Date(),
  city: string = DEFAULT_CITY,
): Promise<IngestResult> {
  const result: IngestResult = {
    city,
    eventsFetched: 0,
    meetingsChanged: 0,
    itemsUpserted: 0,
    itemErrors: 0,
    classified: 0,
    classifyFailed: 0,
    estimatedClassifyCostUsd: 0,
  };

  const events = await fetchEvents({ from: windowFrom(now), to: windowTo(now) });
  result.eventsFetched = events.length;

  // Figure out which events actually changed since we last stored them so we
  // never re-fetch items for unchanged meetings.
  const known = await getKnownMeetingVersions(
    events.map((e) => e.EventId),
    city,
  );

  for (const ev of events) {
    if (known.has(ev.EventId) && !eventHasChanged(ev, known.get(ev.EventId) ?? null)) {
      continue;
    }

    // Store the meeting first so item FKs resolve; capture its surrogate id.
    let meetingId: number;
    try {
      meetingId = await upsertMeeting(toMeeting(ev, city));
      result.meetingsChanged++;
    } catch (err) {
      result.itemErrors++;
      logItemError(`meeting ${ev.EventId}`, err);
      continue;
    }

    // Fetch and store the agenda items, isolating per-item failures.
    let items: LegistarEventItem[] = [];
    try {
      items = await fetchEventItems(ev.EventId);
    } catch (err) {
      result.itemErrors++;
      logItemError(`eventitems ${ev.EventId}`, err);
      continue;
    }

    for (const it of items) {
      try {
        await upsertAgendaItem(toAgendaItem(it, meetingId, city));
        result.itemsUpserted++;
      } catch (err) {
        result.itemErrors++;
        logItemError(`item ${it.EventItemId}`, err);
      }
    }
  }

  // Classify everything still unclassified (idempotent; budget-capped).
  const pending = await getUnclassifiedItems(city);
  const classifyResult = await classifyItems(pending, city);
  result.classified = classifyResult.classified;
  result.classifyFailed = classifyResult.failed;
  result.estimatedClassifyCostUsd = classifyResult.estimatedCostUsd;

  return result;
}

function logItemError(context: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  // eslint-disable-next-line no-console
  console.error(`[ingest] ${context}: ${message}`);
}
