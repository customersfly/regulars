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

// This page is the email opt-out, and only that. Texts are stopped by replying
// STOP, which Twilio enforces on its own block list — so there is deliberately
// no button here for them. Offering one would create a second kind of SMS
// opt-out that exists only in our database, leaving smsOptedOutAt as something
// to reason about rather than a plain cache of what Twilio already knows.
//
// GET is intentionally read-only: email link-scanners issue GET requests, so
// unsubscribing here would opt people out who never clicked. The actual opt-out
// is the POST action below, reached from the page's own form.
export const load: PageServerLoad = async ({ url }) => {
  const token = url.searchParams.get('token') ?? '';
  if (!token) return { status: 'not-found' as const };
  const row = await lookup(token);
  if (!row) return { status: 'not-found' as const };
  return {
    status: row.emailOptedOutAt ? ('already' as const) : ('confirm' as const),
    restaurantName: row.restaurantName,
    // The page is the restaurant's, drawn on the guest paper with its mark.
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
