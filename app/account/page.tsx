// Subscriber self-management page (placeholder for Phase 1).
//
// Looks up a subscriber by their unsubscribe token (?token=...) and shows
// status plus actions. Full account management (Stripe billing portal, keyword
// editing) lands in later phases; for now it surfaces the unsubscribe action.

import { getSubscriberByToken } from "@/src/db";

export const dynamic = "force-dynamic";

export default async function AccountPage({
  searchParams,
}: {
  searchParams: { token?: string };
}) {
  const token = searchParams.token;
  const subscriber = token ? await getSubscriberByToken(token).catch(() => null) : null;

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-bold">Your subscription</h1>

      {!token ? (
        <p className="mt-6 text-gray-600">
          Open the personalized link from any Asgard email to manage your subscription.
        </p>
      ) : !subscriber ? (
        <p className="mt-6 text-gray-600">We couldn’t find a subscription for that link.</p>
      ) : (
        <div className="mt-6 space-y-4">
          <dl className="grid grid-cols-3 gap-y-2 text-sm">
            <dt className="text-gray-500">Email</dt>
            <dd className="col-span-2">{subscriber.email}</dd>
            <dt className="text-gray-500">Plan</dt>
            <dd className="col-span-2 capitalize">{subscriber.tier}</dd>
            <dt className="text-gray-500">Status</dt>
            <dd className="col-span-2 capitalize">
              {subscriber.active ? subscriber.status : "unsubscribed"}
            </dd>
          </dl>

          {subscriber.active && (
            <form action="/api/subscribe" method="post">
              <input type="hidden" name="action" value="unsubscribe" />
              <input type="hidden" name="token" value={subscriber.unsubscribe_token} />
              <button
                type="submit"
                className="rounded-md border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50"
              >
                Unsubscribe
              </button>
            </form>
          )}
        </div>
      )}
    </main>
  );
}
