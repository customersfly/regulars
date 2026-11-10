import { DEMO_RETENTION_DAYS, DEMO_SLUG, demoVisit } from '#lib/server/demo.js';
import { firstName } from '#lib/guest-name.js';
import { demoProgress } from '#lib/components/demo/steps.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
  // Personalized from the visitor's demo-offer cookie.
  const { visitor } = await demoVisit(cookies);

  return {
    progress: demoProgress(visitor),
    offerToken: visitor?.token ?? null,
    // The cookie outlives the tab, so a visitor can come back to a hub that
    // knows them. Greeted by the first word of the name they typed, which is
    // the rule every guest-facing surface follows (#lib/guest-name).
    name: visitor ? firstName(visitor.name) : null,
    demoSlug: DEMO_SLUG,
    // Quoted from the constant the purge runs on, so the copy cannot drift from it.
    retentionDays: DEMO_RETENTION_DAYS
  };
};
