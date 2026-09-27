import { DEMO_SLUG, demoVisit, purgeDemoData } from '$lib/server/demo';
import { dashboardStats, demoActivity } from '$lib/server/dashboard';
import { demoProgress } from '$lib/components/demo/steps';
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
    demoSlug: DEMO_SLUG,
    stats,
    activity,
    // Field by field: the visitor row also carries the unsubscribe token, a credential.
    visitor: visitor ? { clickedAt: visitor.clickedAt, redeemedAt: visitor.redeemedAt } : null,
    progress: demoProgress(visitor)
  };
};
