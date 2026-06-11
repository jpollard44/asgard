// Marketing landing page (placeholder for Phase 1).
//
// Lives in the (marketing) route group so it resolves at "/" without adding a
// path segment. The subscribe form posts to /api/subscribe.

import Link from "next/link";

export default function LandingPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-20">
      <p className="text-sm font-medium uppercase tracking-wide text-blue-600">
        Corona, California
      </p>
      <h1 className="mt-3 text-4xl font-bold tracking-tight">Asgard</h1>
      <p className="mt-4 text-lg text-gray-600">
        Plain-English intelligence on what your city government is actually doing —
        every meeting, agenda item, and decision, summarized and searchable.
      </p>

      <form action="/api/subscribe" method="post" className="mt-10 flex gap-2">
        <input
          type="email"
          name="email"
          required
          placeholder="you@example.com"
          aria-label="Email address"
          className="w-full rounded-md border border-gray-300 px-4 py-2"
        />
        <input type="hidden" name="city" value="corona" />
        <button
          type="submit"
          className="rounded-md bg-blue-600 px-5 py-2 font-medium text-white hover:bg-blue-700"
        >
          Get the free brief
        </button>
      </form>

      <p className="mt-10 text-sm text-gray-500">
        <Link href="/archive" className="underline">
          Browse the brief archive
        </Link>{" "}
        ·{" "}
        <Link href="/account" className="underline">
          Manage your subscription
        </Link>
      </p>
    </main>
  );
}
