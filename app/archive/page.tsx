// Brief archive index. Lists past weekly briefs, most recent first.
//
// Reads directly from the database via src/db. Rendered on demand (no caching)
// so newly published briefs appear immediately.

import Link from "next/link";
import { listBriefs } from "@/src/db";

export const dynamic = "force-dynamic";

export default async function ArchiveIndex() {
  let briefs: Awaited<ReturnType<typeof listBriefs>> = [];
  let loadError: string | null = null;
  try {
    briefs = await listBriefs();
  } catch (err) {
    loadError = err instanceof Error ? err.message : String(err);
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-bold">Brief archive</h1>
      <p className="mt-2 text-gray-600">Weekly summaries of Corona city government.</p>

      {loadError ? (
        <p className="mt-8 text-sm text-gray-500">
          The archive is not available yet. ({loadError})
        </p>
      ) : briefs.length === 0 ? (
        <p className="mt-8 text-sm text-gray-500">No briefs have been published yet.</p>
      ) : (
        <ul className="mt-8 divide-y divide-gray-100">
          {briefs.map((b) => (
            <li key={b.week} className="py-4">
              <Link href={`/archive/${b.week}`} className="font-medium text-blue-600 underline">
                {b.title ?? b.week}
              </Link>
              <span className="ml-2 text-sm text-gray-500">{b.week}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
