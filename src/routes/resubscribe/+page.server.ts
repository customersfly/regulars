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
 * The only thing that may put an opted-out address back on the list: the
 * public signup form cannot, or a stranger could resubscribe someone else.
 * GET is read-only, since link scanners issue GETs; the POST is the only
 * write. See docs/decisions.md, "Re-subscribing needs proof of inbox ownership".
 */
export const load: PageServerLoad = async ({ url }) => {
  const token = url.searchParams.get('token') ?? '';
  if (!token) return { status: 'not-found' as const };
  const row = await lookup(token);
  if (!row) return { status: 'not-found' as const };
  return {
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
      // Guarded on isNotNull so a replayed POST never moves `emailConsentAt`
      // on a subscribed row.
      await db
        .update(customer)
        .set({ emailOptedOutAt: null, emailConsentAt: new Date() })
        .where(and(eq(customer.unsubscribeToken, token), isNotNull(customer.emailOptedOutAt)));
    }
    // Always reports success, so an unknown token gives no enumeration signal.
    return { done: true as const };
  }
};
