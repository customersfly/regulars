import { error, redirect } from '@sveltejs/kit';
import { followReferralLink } from '#lib/server/referrals.js';
import type { PageServerLoad } from './$types';

/**
 * A page rather than an endpoint, so a dead link shows the guest error page. 302, since where a
 * code lands is ours to change.
 */
export const load: PageServerLoad = async ({ params, getClientAddress }) => {
  const link = await followReferralLink(params.code, getClientAddress());
  if (link.kind === 'signup') redirect(302, link.path);
  if (link.kind === 'limited') error(429, 'Too many requests. Please try again in a little while.');
  error(404, 'This link doesn’t work');
};
