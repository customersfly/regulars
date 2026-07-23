import { and, eq, isNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, restaurant } from '$lib/server/db/schema';
import type { Actions, PageServerLoad } from './$types';

async function lookup(token: string) {
  const [row] = await db
    .select({
      id: customer.id,
      unsubscribedAt: customer.unsubscribedAt,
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
    restaurantName: row.restaurantName
  };
};

export const actions: Actions = {
  default: async ({ url }) => {
    // Token comes from the query string (both the confirm form and providers'
    // one-click POST hit this same URL); the request body is ignored.
    const token = url.searchParams.get('token') ?? '';
    if (token) {
      await db
        .update(customer)
        .set({ unsubscribedAt: new Date() })
        .where(and(eq(customer.unsubscribeToken, token), isNull(customer.unsubscribedAt)));
    }
    return { done: true as const };
  }
};
