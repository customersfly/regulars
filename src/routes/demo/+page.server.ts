import {
  DEMO_OFFER_COOKIE,
  DEMO_OFFER_DAYS,
  DEMO_SLUG,
  demoVisitor,
  ensureDemoRestaurant
} from '$lib/server/demo';
import { firstName } from '$lib/guest-name';
import { demoProgress } from '$lib/components/demo/steps';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
  const rest = await ensureDemoRestaurant();

  // Personalized from the visitor's demo-offer cookie.
  const visitor = await demoVisitor(rest.id, cookies.get(DEMO_OFFER_COOKIE));

  return {
    progress: demoProgress(visitor),
    offerToken: visitor?.token ?? null,
    // The cookie outlives the tab, so a visitor can come back to a hub that
    // knows them. Greeted by the first word of the name they typed, which is
    // the rule every guest-facing surface follows ($lib/guest-name).
    name: visitor ? firstName(visitor.name) : null,
    demoSlug: DEMO_SLUG,
    // Stated on the pass, beside the button that asks for a real address and a
    // real number. A retention window quoted from the constant the purge runs
    // on cannot drift from the purge.
    retentionDays: DEMO_OFFER_DAYS
  };
};
