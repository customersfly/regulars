import { demoVisit } from '#lib/server/demo.js';
import { chosenOf } from '#lib/server/offer-items.js';
import { findAutomation } from '#lib/server/automations.js';
import type { PageServerLoad } from './$types';

/**
 * Where the demo's tracked links land. The promo code is read from the offer,
 * never hard-coded: it must be the code in the guest's message.
 */
export const load: PageServerLoad = async ({ cookies }) => {
  const { rest, visitor } = await demoVisit(cookies);
  // The gift the visitor picked on the way here; the first gift while a choice is still open.
  const own = visitor
    ? (chosenOf(visitor.items, visitor.chosenItemId) ?? visitor.items[0])
    : undefined;
  const welcome = own ? undefined : await findAutomation(rest.id, 'welcome');

  return {
    restaurantName: rest.name,
    offerDescription: own?.description ?? welcome?.offers[0].description ?? '',
    promoCode: own?.promoCode ?? welcome?.offers[0].promoCode ?? null,
    /** Whether the visitor got here with an offer of their own behind them. */
    ownOffer: Boolean(own)
  };
};
