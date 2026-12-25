import { formatPhone } from '#lib/format.js';
import { demoProgress } from '#lib/components/demo/steps.js';
import { demoResults, demoVisit } from '#lib/server/demo.js';
import type { PageServerLoad } from './$types';

/** The owner's Results for the made-up restaurant, with the visitor's own visit counted in. */
export const load: PageServerLoad = async ({ cookies }) => {
  const { restaurant, visitor } = await demoVisit(cookies);
  return {
    restaurant: { name: restaurant.name, logoKey: restaurant.logoKey },
    ...(await demoResults(restaurant, visitor)),
    progress: demoProgress(visitor),
    token: visitor?.token ?? null,
    /** Field by field: the visitor row also carries their unsubscribe token, a credential. */
    visitor: visitor && {
      clicked: visitor.clickedAt !== null,
      redeemed: visitor.redeemedAt !== null,
      // The lead form is filled from the demo signup, so asking is one tap.
      prefill: { name: visitor.name, email: visitor.email, phone: formatPhone(visitor.phone) },
    },
  };
};
