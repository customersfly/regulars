import { failedSendCount } from '#lib/server/failed-sends.js';
import { requireRestaurantById } from '#lib/server/guards.js';
import type { LayoutServerLoad } from './$types';

/**
 * The band above every restaurant page, and `restaurant` for the phone menu, which reads it
 * from page data. `failedSends` rides the rail on every tab.
 */
export const load: LayoutServerLoad = async ({ params }) => {
  const r = await requireRestaurantById(params.id);
  return {
    restaurant: {
      id: r.id,
      name: r.name,
      slug: r.slug,
      logoKey: r.logoKey,
      paused: r.pausedAt !== null,
      isDemo: r.isDemo,
    },
    failedSends: await failedSendCount(r.id),
  };
};
