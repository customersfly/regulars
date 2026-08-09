import { restaurantFromParams } from '$lib/server/admin-routes';
import { automationActions, automationPageData, automationTypeFrom } from '$lib/server/automation-routes';
import type { Actions, PageServerLoad } from './$types';

// Wiring only. Authorization is the /admin guard in +layout.server.ts, which
// every route under the prefix inherits; the rules themselves are shared with
// the owner surface in automation-routes.ts.

export const load: PageServerLoad = async (event) => {
  const rest = await restaurantFromParams(event);
  const type = automationTypeFrom(event.params.type);
  return {
    restaurantName: rest.name,
    restaurantId: rest.id,
    ...(await automationPageData(rest, type, event.url.origin))
  };
};

export const actions: Actions = automationActions({
  resolve: restaurantFromParams,
  type: (event) => automationTypeFrom(event.params.type)
});
