import { error, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { customer, restaurant } from '#lib/server/db/schema.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';
import { normalizeReferralCode, referralSignupPath } from '#lib/server/referrals.js';
import type { RequestHandler } from './$types';

/**
 * A guest's referral link: short enough for a text, and free of the restaurant's
 * slug so the text spends its septets on the promise. It only resolves, onto
 * the ordinary signup page carrying the code, and never writes; the signup
 * action is what credits the referrer. 302 rather than 301: where a code lands
 * is ours to change. See docs/decisions.md, "Referral links go through /r".
 */
export const GET: RequestHandler = async ({ params, getClientAddress }) => {
  // The most widely pasted URL in the product, and a database read each time.
  // Per address, on the terms the offer page's doors use.
  if (!(await consumeRateLimit(`referral:ip:${getClientAddress()}`, 60, 3600))) {
    error(429, 'Too many requests. Please try again in a little while.');
  }

  const code = normalizeReferralCode(params.code);
  const [row] = code
    ? await db
        .select({ slug: restaurant.slug, isDemo: restaurant.isDemo })
        .from(customer)
        .innerJoin(restaurant, eq(restaurant.id, customer.restaurantId))
        .where(eq(customer.referralCode, code))
        .limit(1)
    : [];

  // The demo runs no referral programme, so none of its guests was ever given a link.
  if (!row || row.isDemo) error(404, 'This link doesn’t work');

  redirect(302, referralSignupPath(row.slug, code));
};
