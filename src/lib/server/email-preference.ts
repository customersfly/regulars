import { error } from '@sveltejs/kit';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { resubscribeUrl } from '#lib/guest-links.js';
import { db } from '#lib/server/db/index.js';
import { customer, restaurant, type Customer } from '#lib/server/db/schema.js';
import { isPaused } from '#lib/server/eligibility.js';
import { sendEmail } from '#lib/server/email/send.js';
import { confirmResubscribeEmail } from '#lib/server/email/templates/guest.js';
import { letterhead, type Sender } from '#lib/server/messages.js';

/**
 * A guest's own say over the email list, through the unsubscribe token every marketing email
 * carries. Texts are not here: Twilio enforces STOP. The pages only read on GET (link scanners
 * issue GETs); each write is guarded so a replayed POST changes nothing.
 */

/** The token and its guest as the two pages need them. An unknown token is a 404. */
export async function subscriptionFor(token: string) {
  const [row] = await db()
    .select({
      subscribed: sql<boolean>`${customer.emailOptedOutAt} is null`,
      restaurantName: restaurant.name,
      restaurantSlug: restaurant.slug,
      logoKey: restaurant.logoKey,
      accent: restaurant.accent,
    })
    .from(customer)
    .innerJoin(restaurant, eq(customer.restaurantId, restaurant.id))
    .where(eq(customer.unsubscribeToken, token))
    .limit(1);
  if (!row) error(404, 'This link doesn’t work');
  return { ...row, token };
}

/** Stops email. The first opt-out's timestamp is kept. */
export async function unsubscribe(token: string): Promise<void> {
  if (!token) return;
  await db()
    .update(customer)
    .set({ emailOptedOutAt: new Date() })
    .where(and(eq(customer.unsubscribeToken, token), isNull(customer.emailOptedOutAt)));
}

/**
 * Restores email with this click as fresh consent: the only way an opted-out address gets back
 * on the list, since the public signup form cannot prove the inbox is theirs.
 */
export async function resubscribe(token: string): Promise<void> {
  if (!token) return;
  await db()
    .update(customer)
    .set({ emailOptedOutAt: null, emailConsentAt: new Date() })
    .where(and(eq(customer.unsubscribeToken, token), isNotNull(customer.emailOptedOutAt)));
}

/**
 * Mails an opted-out guest who signed up again the tokenised link back onto the list, and says
 * whether it went. Not gated on the opt-out (that is what it asks about); a pause still applies.
 * Operational, so it writes no `message` row.
 */
export async function confirmResubscribe(
  guest: Pick<Customer, 'id' | 'email' | 'unsubscribeToken'>,
  from: Sender & Pick<typeof restaurant.$inferSelect, 'pausedAt'>,
  origin: string,
): Promise<boolean> {
  if (isPaused(from)) return false;
  const sent = await sendEmail({
    ...confirmResubscribeEmail({
      ...letterhead(from, origin),
      resubscribeUrl: resubscribeUrl(origin, guest.unsubscribeToken),
    }),
    to: guest.email,
  });
  if (sent.status !== 'sent') {
    console.error(
      `email-preference: confirmation not sent to customer ${guest.id}: ${sent.status}`,
    );
  }
  return sent.status === 'sent';
}
