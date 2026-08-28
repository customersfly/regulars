import { error, redirect } from '@sveltejs/kit';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer, restaurant } from '$lib/server/db/schema';
import type { RequestHandler } from './$types';

/**
 * The tracked offer link: sends the guest to the restaurant's own online
 * ordering site, recording on the way through that this guest engaged.
 *
 * Every guest-facing offer message carries one of these instead of a raw
 * ordering URL, for two reasons. It is the engagement signal — the reminder
 * goes only to guests who never clicked, the review request follows the click,
 * and the dashboard's click figures count them — and, like `/review/{token}`,
 * it is a fixed ~63 characters whatever the restaurant's ordering URL looks
 * like, which is a length the SMS templates can be assembled against.
 *
 * The token is the guest's own offer token, already unguessable and already
 * minted; a second kind of token would be a second thing to expire and revoke.
 *
 * The click is stamped first-click-wins and never blocks the redirect — the
 * guest is on their way to place an order, and our bookkeeping losing a race
 * is not their problem. Prefetches and HEAD probes are not clicks: mail
 * clients and link scanners fetch links the guest never tapped, so those skip
 * the stamp. (A scanner that issues a plain GET is indistinguishable from a
 * guest and still counts — see decisions.md on the tracked-link pivot.)
 *
 * A **paused** restaurant still redirects: pausing suppresses sends, not links
 * already sitting in guests' inboxes.
 *
 * 302 rather than 301: the ordering URL is an editable field, and a permanent
 * redirect would be cached in the guest's browser past the edit. The
 * destination is only ever the stored column — never anything from the
 * request — so this cannot be steered anywhere an admin or owner didn't set.
 */
export const GET: RequestHandler = async ({ params, request }) => {
  const [row] = await db
    .select({ id: offer.id, url: restaurant.orderingUrl })
    .from(offer)
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .where(eq(offer.token, params.token))
    .limit(1);

  // No row and no ordering URL are the same answer to the guest: there is
  // nowhere to send this person.
  if (!row?.url) error(404, 'That link is no longer available.');

  const prefetch =
    request.method === 'HEAD' ||
    request.headers.get('sec-purpose')?.includes('prefetch') ||
    request.headers.get('purpose') === 'prefetch';

  if (!prefetch) {
    try {
      await db
        .update(offer)
        .set({ clickedAt: sql`now()` })
        .where(and(eq(offer.id, row.id), isNull(offer.clickedAt)));
    } catch (e) {
      // The stamp is bookkeeping; the redirect is the guest's order.
      console.error('offer click stamp failed', e);
    }
  }

  redirect(302, row.url);
};
