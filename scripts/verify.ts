// Phase 0 verification: confirm the Legistar Web API is reachable for Corona
// and print 5 meetings. Run with `npm run verify`.
//
// Exits non-zero (and explains) on a 401 or any other failure so this can gate
// a setup checklist.

const ENDPOINT = "https://webapi.legistar.com/v1/corona/events?$top=5&$orderby=EventDate desc";

interface Event {
  EventId: number;
  EventBodyName: string;
  EventDate: string;
  EventTime: string | null;
  EventAgendaStatusName: string | null;
}

async function main(): Promise<void> {
  process.stdout.write(`Fetching: ${ENDPOINT}\n`);

  const res = await fetch(ENDPOINT, { headers: { Accept: "application/json" } });

  if (res.status === 401) {
    process.stderr.write(
      "ERROR: Legistar returned 401 Unauthorized. This Corona endpoint requires " +
        "credentials. Stopping — resolve API access before continuing.\n",
    );
    process.exit(1);
  }

  if (!res.ok) {
    process.stderr.write(`ERROR: Legistar returned ${res.status} ${res.statusText}\n`);
    process.exit(1);
  }

  const events = (await res.json()) as Event[];
  process.stdout.write(`OK: received ${events.length} meeting(s).\n\n`);

  for (const ev of events) {
    const date = ev.EventDate ? ev.EventDate.slice(0, 10) : "(no date)";
    const time = ev.EventTime ?? "";
    const status = ev.EventAgendaStatusName ?? "—";
    process.stdout.write(
      `  #${ev.EventId}  ${date} ${time}  ${ev.EventBodyName}  [agenda: ${status}]\n`,
    );
  }
  process.stdout.write("\nLegistar access verified.\n");
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`ERROR: ${message}\n`);
  process.exit(1);
});
