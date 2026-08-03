import { error, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer, restaurant } from '$lib/server/db/schema';
import type { RequestHandler } from './$types';

/**
 * A short, fixed-length stand-in for a restaurant's Google review link.
 *
 * It exists for the review-request **text**. A Google review URL is arbitrary
 * and routinely over ninety characters, and unlike an offer description it
 * cannot be trimmed — a truncated URL is a dead one — so a single long link
 * pushes the message into a second billed segment or out of the budget
 * entirely. `{origin}/review/{token}` is ~70 characters whatever the restaurant
 * put in the field, which is a length the template can be assembled against.
 *
 * The token is the guest's own offer token, already unguessable and already
 * minted; a second kind of token would be a second thing to expire and revoke.
 * Nothing here is secret in the way `/unsubscribe` is — the destination is a
 * public review page — so this only resolves, and never writes.
 *
 * 302 rather than 301: the restaurant's review URL is an editable field, and a
 * permanent redirect would be cached in the guest's browser past the edit.
 */
export const GET: RequestHandler = async ({ params }) => {
  const [row] = await db
    .select({ url: restaurant.googleReviewUrl })
    .from(offer)
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .where(eq(offer.token, params.token))
    .limit(1);

  // No row and no review URL are the same answer to the guest, and neither is
  // worth distinguishing for them: there is nowhere to send this person. A
  // review request is only ever sent when the field is set, so an empty one
  // here means it was cleared after the send went out.
  if (!row?.url) error(404, 'That review link is no longer available.');

  redirect(302, row.url);
};
