import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, restaurant } from './db/schema';

/**
 * A guest's own say over the email list, through the unsubscribe token every
 * marketing email carries: `/unsubscribe` and its mirror `/resubscribe`. Texts
 * are not here: Twilio enforces STOP. Opening either page only reads, since link
 * scanners issue GETs; each write is guarded so a replayed POST changes nothing.
 * See docs/decisions.md, "Re-subscribing needs proof of inbox ownership".
 */

/** The token's guest, as far as the two pages need them: whether they are on the list, and whose list it is. */
export async function subscriptionFor(token: string) {
  if (!token) return undefined;
  const [row] = await db
    .select({
      subscribed: sql<boolean>`${customer.emailOptedOutAt} is null`,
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

/** Stops email. The first opt-out's timestamp is kept. */
export async function unsubscribe(token: string): Promise<void> {
  if (!token) return;
  await db
    .update(customer)
    .set({ emailOptedOutAt: new Date() })
    .where(and(eq(customer.unsubscribeToken, token), isNull(customer.emailOptedOutAt)));
}

/**
 * Restores email, with this click as the fresh consent. The only way an
 * opted-out address gets back on the list: the public signup form cannot, or a
 * stranger could resubscribe someone else. A subscribed guest's consent never moves.
 */
export async function resubscribe(token: string): Promise<void> {
  if (!token) return;
  await db
    .update(customer)
    .set({ emailOptedOutAt: null, emailConsentAt: new Date() })
    .where(and(eq(customer.unsubscribeToken, token), isNotNull(customer.emailOptedOutAt)));
}
