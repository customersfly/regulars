import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, offer } from '$lib/server/db/schema';
import {
  DEMO_OFFER_COOKIE,
  DEMO_OFFER_DAYS,
  DEMO_SLUG,
  ensureDemoRestaurant
} from '$lib/server/demo';
import { firstName } from '$lib/guest-name';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
  await ensureDemoRestaurant();

  // Personalize the hub from the visitor's demo-offer cookie. The third beat
  // settles on either engagement signal — the online door's click or the
  // in-store redemption — since the demo restaurant has both doors and the
  // walkthrough asks for whichever the visitor prefers.
  const token = cookies.get(DEMO_OFFER_COOKIE);
  let progress: 'none' | 'offer' | 'used' = 'none';
  let offerToken: string | null = null;
  let name: string | null = null;
  if (token) {
    const [row] = await db
      .select({ offer, customer })
      .from(offer)
      .innerJoin(customer, eq(offer.customerId, customer.id))
      .where(eq(offer.token, token))
      .limit(1);
    if (row) {
      offerToken = row.offer.token;
      progress = row.offer.clickedAt || row.offer.redeemedAt ? 'used' : 'offer';
      // The cookie outlives the tab, so a visitor can come back to a hub that
      // knows them. Greeted by the first word of the name they typed, which is
      // the rule every guest-facing surface follows ($lib/guest-name).
      name = firstName(row.customer.name);
    }
  }

  return {
    progress,
    offerToken,
    name,
    demoSlug: DEMO_SLUG,
    // Stated on the pass, beside the button that asks for a real address and a
    // real number. A retention window quoted from the constant the purge runs
    // on cannot drift from the purge.
    retentionDays: DEMO_OFFER_DAYS
  };
};
