import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer } from '$lib/server/db/schema';
import { DEMO_OFFER_COOKIE, DEMO_SLUG, ensureDemoRestaurant } from '$lib/server/demo';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
  await ensureDemoRestaurant();

  // Personalize the hub from the visitor's demo-offer cookie. `clickedAt` is
  // the walkthrough's third beat: it flips the moment the visitor uses their
  // tracked ordering link.
  const token = cookies.get(DEMO_OFFER_COOKIE);
  let progress: 'none' | 'offer' | 'clicked' = 'none';
  let offerToken: string | null = null;
  if (token) {
    const [row] = await db.select().from(offer).where(eq(offer.token, token)).limit(1);
    if (row) {
      offerToken = row.token;
      progress = row.clickedAt ? 'clicked' : 'offer';
    }
  }

  return { progress, offerToken, demoSlug: DEMO_SLUG };
};
