import { DEMO_SLUG, demoVisit, purgeDemoData } from '#lib/server/demo.js';
import { dashboardStats, demoActivity } from '#lib/server/dashboard.js';
import { demoProgress } from '#lib/components/demo/steps.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
  await purgeDemoData();
  const { rest, visitor } = await demoVisit(cookies);

  const [stats, activity] = await Promise.all([
    dashboardStats(rest),
    demoActivity(rest.id, visitor?.token)
  ]);

  return {
    restaurantName: rest.name,
    // What the owner band draws: the same mark, name and rail as the real dashboard.
    restaurant: { id: rest.id, name: rest.name, slug: rest.slug, logoKey: rest.logoKey },
    demoSlug: DEMO_SLUG,
    stats,
    activity,
    // Field by field: the visitor row also carries the unsubscribe token, a credential.
    visitor: visitor ? { clickedAt: visitor.clickedAt, redeemedAt: visitor.redeemedAt } : null,
    progress: demoProgress(visitor)
  };
};
