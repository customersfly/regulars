import { requireMembership } from '$lib/server/membership';
import { broadcastActions, listPageData } from '$lib/server/broadcast-routes';
import type { Actions, PageServerLoad } from './$types';

// Wiring only. Which restaurant an owner may touch is decided by
// requireOwnerRestaurant, from their session; everything else lives in
// broadcast-routes.ts, shared with the admin surface.

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.restaurantId);
  return { restaurantName: rest.name, ...(await listPageData(rest.id)) };
};

export const actions: Actions = broadcastActions({
  resolve: (event) => requireMembership(event, event.params.restaurantId ?? ''),
  basePath: (event) => `/dashboard/${event.params.restaurantId ?? ''}/broadcasts`,
  campaignId: () => ''
});
