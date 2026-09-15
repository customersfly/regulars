import { and, eq, isNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, restaurant } from '$lib/server/db/schema';
import type { Actions, PageServerLoad } from './$types';

async function lookup(token: string) {
  const [row] = await db
    .select({
      id: customer.id,
      emailOptedOutAt: customer.emailOptedOutAt,
      restaurantName: restaurant.name,
      logoKey: restaurant.logoKey,
      accent: restaurant.accent
    })
    .from(customer)
    .innerJoin(restaurant, eq(customer.restaurantId, restaurant.id))
    .where(eq(customer.unsubscribeToken, token))
    .limit(1);
  return row;
}

// The email opt-out only: texts are stopped by replying STOP, which Twilio
// enforces, so there is deliberately no SMS button here. GET is read-only:
// link scanners issue GETs, so the opt-out is the POST action below.
export const load: PageServerLoad = async ({ url }) => {
  const token = url.searchParams.get('token') ?? '';
  if (!token) return { status: 'not-found' as const };
  const row = await lookup(token);
  if (!row) return { status: 'not-found' as const };
  return {
    status: row.emailOptedOutAt ? ('already' as const) : ('confirm' as const),
    restaurantName: row.restaurantName,
    logoKey: row.logoKey,
    accent: row.accent
  };
};

export const actions: Actions = {
  default: async ({ url }) => {
    // Token comes from the query string, never from the body.
    const token = url.searchParams.get('token') ?? '';
    if (token) {
      // Guarded on isNull so the first opt-out timestamp is preserved.
      await db
        .update(customer)
        .set({ emailOptedOutAt: new Date() })
        .where(and(eq(customer.unsubscribeToken, token), isNull(customer.emailOptedOutAt)));
    }
    // Always reports success, so an unknown token gives no enumeration signal.
    return { done: true as const };
  }
};
