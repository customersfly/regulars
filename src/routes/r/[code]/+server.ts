import { error, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, restaurant } from '$lib/server/db/schema';
import { normalizeReferralCode, referralSignupPath } from '$lib/server/referrals';
import type { RequestHandler } from './$types';

/**
 * A guest's referral link: short enough for a text, and free of the restaurant's
 * slug so the text spends its septets on the promise. It only resolves, onto
 * the ordinary signup page carrying the code, and never writes; the signup
 * action is what credits the referrer. 302 rather than 301: where a code lands
 * is ours to change. See docs/decisions.md, "Referral links go through /r".
 */
export const GET: RequestHandler = async ({ params }) => {
  const code = normalizeReferralCode(params.code);
  const [row] = code
    ? await db
        .select({ slug: restaurant.slug, isDemo: restaurant.isDemo })
        .from(customer)
        .innerJoin(restaurant, eq(restaurant.id, customer.restaurantId))
        .where(eq(customer.referralCode, code))
        .limit(1)
    : [];

  // The demo's guests are purged within the hour and have nobody to refer.
  if (!row || row.isDemo) error(404, 'That link is no longer available.');

  redirect(302, referralSignupPath(row.slug, code));
};
