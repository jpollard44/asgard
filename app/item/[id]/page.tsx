// Permalink for a single agenda item, addressed by its surrogate id.

import Link from "next/link";
import { notFound } from "next/navigation";
import { getItem } from "@/src/db";

export const dynamic = "force-dynamic";

export default async function ItemPage({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id)) notFound();

  const item = await getItem(id).catch(() => null);
  if (!item) notFound();

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <Link href="/archive" className="text-sm text-blue-600 underline">
        ← Archive
      </Link>

      <h1 className="mt-4 text-2xl font-bold">{item.title ?? "Agenda item"}</h1>

      {item.summary && <p className="mt-4 text-lg text-gray-700">{item.summary}</p>}

      <dl className="mt-8 grid grid-cols-3 gap-y-3 text-sm">
        {item.agenda_number && (
          <>
            <dt className="text-gray-500">Agenda #</dt>
            <dd className="col-span-2">{item.agenda_number}</dd>
          </>
        )}
        {item.status && (
          <>
            <dt className="text-gray-500">Status</dt>
            <dd className="col-span-2">{item.status}</dd>
          </>
        )}
        {item.significance !== null && (
          <>
            <dt className="text-gray-500">Significance</dt>
            <dd className="col-span-2">{item.significance} / 5</dd>
          </>
        )}
        {item.categories && item.categories.length > 0 && (
          <>
            <dt className="text-gray-500">Categories</dt>
            <dd className="col-span-2">{item.categories.join(", ")}</dd>
          </>
        )}
        {item.addresses && item.addresses.length > 0 && (
          <>
            <dt className="text-gray-500">Locations</dt>
            <dd className="col-span-2">{item.addresses.join("; ")}</dd>
          </>
        )}
        {item.result && (
          <>
            <dt className="text-gray-500">Result</dt>
            <dd className="col-span-2">{item.result}</dd>
          </>
        )}
      </dl>

      {item.action_text && (
        <section className="mt-8">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
            Official text
          </h2>
          <p className="mt-2 whitespace-pre-wrap text-gray-700">{item.action_text}</p>
        </section>
      )}
    </main>
  );
}
