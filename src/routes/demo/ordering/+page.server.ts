import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer } from '$lib/server/db/schema';
import { DEMO_OFFER_COOKIE, DEMO_SLUG, ensureDemoRestaurant } from '$lib/server/demo';
import { chosenOf, offerItemsJson, parseItems } from '$lib/server/offer-items';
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
    // The gift the visitor picked on the way here — the online door is what
    // picks one, so a visitor arriving from `/go` has one. A visitor who typed
    // this URL with a choice still open sees the first gift, the way a real
    // ordering site shows one code.
    const [row] = await db
      .select({ chosenItemId: offer.chosenItemId, items: offerItemsJson() })
      .from(offer)
      .where(eq(offer.token, token))
      .limit(1);
    if (row) {
      const items = parseItems(row.items);
      own = chosenOf(items, row.chosenItemId) ?? items[0];
    }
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
