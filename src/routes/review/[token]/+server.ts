import { error, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { offer, restaurant } from '#lib/server/db/schema.js';
import type { RequestHandler } from './$types';

/**
 * A short, fixed-length stand-in for a restaurant's Google review link, for
 * the review-request text's segment budget. The token is the guest's own offer
 * token; this only resolves, and never writes. 302 rather than 301 because the
 * review URL is editable. See docs/decisions.md, "The review request text goes through /review".
 */
export const GET: RequestHandler = async ({ params }) => {
  const [row] = await db
    .select({ url: restaurant.googleReviewUrl })
    .from(offer)
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .where(eq(offer.token, params.token))
    .limit(1);

  // No row and no review URL are the same answer: nowhere to send this person.
  if (!row?.url) error(404, 'This review link doesn’t work');

  // Google's page, so the redirect has to be marked as leaving the origin.
  redirect(302, row.url, { external: true });
};
