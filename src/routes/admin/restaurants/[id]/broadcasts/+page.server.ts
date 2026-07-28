import { restaurantFromParams } from '$lib/server/admin-routes';
import { broadcastActions, listPageData } from '$lib/server/broadcast-routes';
import type { Actions, PageServerLoad } from './$types';

// Wiring only. Authorization is the /admin guard in +layout.server.ts, which
// every route under the prefix inherits; the rules themselves are shared with
// the owner surface in broadcast-routes.ts.
const base = (id: string) => `/admin/restaurants/${id}/broadcasts`;

export const load: PageServerLoad = async (event) => {
  const rest = await restaurantFromParams(event);
  return { restaurantName: rest.name, restaurantId: rest.id, ...(await listPageData(rest.id)) };
};

export const actions: Actions = broadcastActions({
  resolve: restaurantFromParams,
  basePath: (event) => base(event.params.id ?? ''),
  campaignId: () => ''
});
