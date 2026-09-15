import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, restaurant } from '$lib/server/db/schema';
import type { Actions, PageServerLoad } from './$types';

async function lookup(token: string) {
  const [row] = await db
    .select({
      id: customer.id,
      emailOptedOutAt: customer.emailOptedOutAt,
      restaurantName: restaurant.name,
      restaurantSlug: restaurant.slug,
      logoKey: restaurant.logoKey,
      accent: restaurant.accent
    })
    .from(customer)
    .innerJoin(restaurant, eq(customer.restaurantId, restaurant.id))
    .where(eq(customer.unsubscribeToken, token))
    .limit(1);
  return row;
}

/**
 * The mirror image of /unsubscribe: the only thing that may put an opted-out
 * address back on the list.
 *
 * It exists because the VIP signup form cannot do that job. The form is public
 * and unauthenticated — anyone who knows a guest's email can submit it — so
 * clearing `emailOptedOutAt` there would let a stranger resubscribe someone
 * else. The link that reaches this page is carried by `unsubscribeToken`, which
 * only ever travels to the guest's own inbox, so clicking it is proof of
 * ownership at the same strength as the unsubscribe click that opted them out.
 *
 * GET is read-only for the same reason as /unsubscribe, inverted: email
 * link-scanners issue GET requests, and resubscribing on one would re-enrol
 * people who never clicked. The POST action below is the only write.
 */
export const load: PageServerLoad = async ({ url }) => {
  const token = url.searchParams.get('token') ?? '';
  if (!token) return { status: 'not-found' as const };
  const row = await lookup(token);
  if (!row) return { status: 'not-found' as const };
  return {
    // Not opted out — nothing to confirm, so say they are already subscribed.
    status: row.emailOptedOutAt ? ('confirm' as const) : ('already' as const),
    restaurantName: row.restaurantName,
    restaurantSlug: row.restaurantSlug,
    logoKey: row.logoKey,
    accent: row.accent
  };
};

export const actions: Actions = {
  default: async ({ url }) => {
    // Token comes from the query string, never from the body.
    const token = url.searchParams.get('token') ?? '';
    if (token) {
      // Guarded on isNotNull so a guest who is not opted out is untouched —
      // this must never move `emailConsentAt` on a subscribed row, and the
      // guard is what keeps a replayed POST from doing so.
      await db
        .update(customer)
        .set({ emailOptedOutAt: null, emailConsentAt: new Date() })
        .where(and(eq(customer.unsubscribeToken, token), isNotNull(customer.emailOptedOutAt)));
    }
    // Always reports success, so an unknown token gives no enumeration signal.
    return { done: true as const };
  }
};
