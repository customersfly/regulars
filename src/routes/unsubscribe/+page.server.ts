import { and, eq, isNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, restaurant } from '$lib/server/db/schema';
import type { Actions, PageServerLoad } from './$types';

async function lookup(token: string) {
  const [row] = await db
    .select({
      id: customer.id,
      unsubscribedAt: customer.unsubscribedAt,
      smsOptedOutAt: customer.smsOptedOutAt,
      restaurantName: restaurant.name
    })
    .from(customer)
    .innerJoin(restaurant, eq(customer.restaurantId, restaurant.id))
    .where(eq(customer.unsubscribeToken, token))
    .limit(1);
  return row;
}

// GET is intentionally read-only: email link-scanners issue GET requests, so
// unsubscribing here would opt people out who never clicked. The actual opt-out
// is the POST action below (also the RFC 8058 one-click target).
export const load: PageServerLoad = async ({ url }) => {
  const token = url.searchParams.get('token') ?? '';
  if (!token) return { status: 'not-found' as const };
  const row = await lookup(token);
  if (!row) return { status: 'not-found' as const };
  return {
    status: row.unsubscribedAt ? ('already' as const) : ('confirm' as const),
    textsStopped: Boolean(row.smsOptedOutAt),
    restaurantName: row.restaurantName
  };
};

export const actions: Actions = {
  // This must stay the *default* action — it is the RFC 8058 one-click target,
  // and SvelteKit forbids a default action alongside named ones. So the channel
  // is a body field rather than a second action. Mail providers' one-click POST
  // never sends it, which is correct: an unsubscribe click from an email means
  // stop the emails.
  default: async ({ url, request }) => {
    // Token comes from the query string (both forms and providers' one-click
    // POST hit this same URL), never from the body.
    const token = url.searchParams.get('token') ?? '';
    let channel: 'email' | 'texts' = 'email';
    try {
      channel = (await request.formData()).get('channel') === 'texts' ? 'texts' : 'email';
    } catch {
      // A one-click POST with an unexpected body still means "stop the emails".
    }
    if (token) {
      // Each guarded on isNull so the first opt-out timestamp is preserved.
      const set =
        channel === 'texts' ? { smsOptedOutAt: new Date() } : { unsubscribedAt: new Date() };
      const unset = channel === 'texts' ? customer.smsOptedOutAt : customer.unsubscribedAt;
      await db
        .update(customer)
        .set(set)
        .where(and(eq(customer.unsubscribeToken, token), isNull(unset)));
    }
    // Always reports success, so an unknown token gives no enumeration signal.
    return { done: true as const, channel };
  }
};
