import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer } from '$lib/server/db/schema';
import { DEMO_OFFER_COOKIE, DEMO_SLUG, ensureDemoRestaurant } from '$lib/server/demo';
import { chosenOf, offerItemsJson, parseItems } from '$lib/server/offer-items';
import { findWelcomeCampaign } from '$lib/server/offers';
import type { PageServerLoad } from './$types';

/**
 * Where the demo's tracked links land. The promo code is read from the offer,
 * never hard-coded: it must be the code in the guest's message.
 */
export const load: PageServerLoad = async ({ cookies }) => {
  const rest = await ensureDemoRestaurant();

  const token = cookies.get(DEMO_OFFER_COOKIE);
  let own;
  if (token) {
    // The gift the visitor picked on the way here; the first gift while a choice is still open.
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
