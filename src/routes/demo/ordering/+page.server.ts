import { DEMO_OFFER_COOKIE, DEMO_SLUG, demoVisitor, ensureDemoRestaurant } from '$lib/server/demo';
import { chosenOf } from '$lib/server/offer-items';
import { findAutomation } from '$lib/server/automations';
import type { PageServerLoad } from './$types';

/**
 * Where the demo's tracked links land. The promo code is read from the offer,
 * never hard-coded: it must be the code in the guest's message.
 */
export const load: PageServerLoad = async ({ cookies }) => {
  const rest = await ensureDemoRestaurant();

  // The gift the visitor picked on the way here; the first gift while a choice is still open.
  const visitor = await demoVisitor(rest.id, cookies.get(DEMO_OFFER_COOKIE));
  const own = visitor
    ? (chosenOf(visitor.items, visitor.chosenItemId) ?? visitor.items[0])
    : undefined;
  const welcome = own ? undefined : await findAutomation(rest.id, 'welcome');

  return {
    restaurantName: rest.name,
    demoSlug: DEMO_SLUG,
    offerDescription: own?.description ?? welcome?.description ?? '',
    promoCode: own?.promoCode ?? welcome?.promoCode ?? null,
    /** Whether the visitor got here with an offer of their own behind them. */
    ownOffer: Boolean(own)
  };
};
