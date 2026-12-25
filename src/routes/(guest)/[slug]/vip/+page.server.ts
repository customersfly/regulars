import { error } from '@sveltejs/kit';
import { attributionFor, restaurantBySlug, welcomeOf } from '#lib/server/enrollment.js';
import { campaignGifts } from '#lib/server/offers.js';
import { VIA_PARAM } from '#lib/server/partners.js';
import { REF_PARAM } from '#lib/server/referrals.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
  const found = await restaurantBySlug(params.slug);
  if (!found) error(404, 'We can’t find this restaurant');
  const welcome = await welcomeOf(found.id);
  if (!welcome) error(500, 'This signup page is not fully set up yet.');
  const [gifts, credit] = await Promise.all([
    campaignGifts(welcome.id),
    attributionFor(found, {
      via: url.searchParams.get(VIA_PARAM) ?? '',
      ref: url.searchParams.get(REF_PARAM) ?? '',
    }),
  ]);
  return {
    restaurant: {
      slug: found.slug,
      name: found.name,
      logoKey: found.logoKey,
      accent: found.accent,
      isDemo: found.isDemo,
    },
    /** In set order: the page names a lone gift and numbers several. */
    gifts: gifts.map((g) => g.description.trim()).filter(Boolean),
    /** A key, never an id; the form resolves it again rather than trusting it. */
    via: credit.partner?.key ?? '',
    /** A friend's code on the same terms. It wins when a link carries both. */
    ref: credit.referrer?.referralCode ?? '',
    /** The friend's first name, for the greeting. Never more of them than that. */
    invitedBy: credit.referrer?.firstName || null,
  };
};
