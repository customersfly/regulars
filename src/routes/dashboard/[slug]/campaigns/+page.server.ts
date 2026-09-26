import { requireMembership } from '$lib/server/membership';
import { broadcastActions, listPageData } from '$lib/server/broadcast-routes';
import type { Actions, PageServerLoad } from './$types';

// Wiring only. `resolve` carries requireMembership into every action the factory builds;
// a POST runs no parent load, so it is the only thing in front of them.

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event);
  return listPageData(rest);
};

export const actions: Actions = broadcastActions({
  resolve: requireMembership,
  basePath: (event) => `/dashboard/${event.params.slug ?? ''}/campaigns`,
  campaignId: () => ''
});
