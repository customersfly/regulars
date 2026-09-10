import { asc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer, offerItem } from '$lib/server/db/schema';
import { DEMO_OFFER_COOKIE, DEMO_SLUG, ensureDemoRestaurant } from '$lib/server/demo';
import { findWelcomeCampaign } from '$lib/server/offers';
import type { PageServerLoad } from './$types';

/**
 * Where the demo's tracked links land, and the one page that has to say what a
 * tap just did.
 *
 * It reads the offer rather than writing the copy out: the code on this page is
 * the code in the guest's message, and a hard-coded one drifts the first time
 * the demo's welcome offer is reworded. The visitor's own offer is used when
 * the cookie names one — a guest arriving from `/go/{token}` always has it —
 * and the campaign's template stands in for anyone who reaches this URL
 * directly.
 */
export const load: PageServerLoad = async ({ cookies }) => {
  const rest = await ensureDemoRestaurant();

  const token = cookies.get(DEMO_OFFER_COOKIE);
  let own;
  if (token) {
    // The visitor's first gift. The demo's welcome carries one, deliberately
    // (its walkthrough is about the loop, not about how many vouchers fit on a
    // page), and this stand-in ordering site shows one code the way a real
    // one would.
    const [row] = await db
      .select({ description: offerItem.description, promoCode: offerItem.promoCode })
      .from(offerItem)
      .innerJoin(offer, eq(offer.id, offerItem.offerId))
      .where(eq(offer.token, token))
      .orderBy(asc(offerItem.position), asc(offerItem.id))
      .limit(1);
    own = row;
  }
  const welcome = own ? undefined : await findWelcomeCampaign(rest.id);

  return {
    restaurantName: rest.name,
    demoSlug: DEMO_SLUG,
    offerDescription: own?.description ?? welcome?.description ?? '',
    promoCode: own?.promoCode ?? welcome?.promoCode ?? null,
    /** Whether the visitor got here with an offer of their own behind them. */
    ownOffer: Boolean(own)
  };
};
