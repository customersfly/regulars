import { requireMembership } from '$lib/server/membership';
import { broadcastActions, listPageData } from '$lib/server/broadcast-routes';
import type { Actions, PageServerLoad } from './$types';

// Wiring only. Which restaurant an owner may touch is decided by
// requireMembership, against the id in the path; everything else lives in
// broadcast-routes.ts, shared with the admin surface. Note `resolve` is what
// carries that check into every action the factory builds — a POST runs no
// parent load, so this is the only thing standing in front of them.

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.restaurantId);
  return { restaurantName: rest.name, ...(await listPageData(rest.id)) };
};

export const actions: Actions = broadcastActions({
  resolve: (event) => requireMembership(event, event.params.restaurantId ?? ''),
  basePath: (event) => `/dashboard/${event.params.restaurantId ?? ''}/broadcasts`,
  campaignId: () => ''
});
