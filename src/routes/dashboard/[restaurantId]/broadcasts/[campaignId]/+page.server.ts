import { requireMembership } from '$lib/server/membership';
import { broadcastActions, editorPageData, NEW } from '$lib/server/broadcast-routes';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.restaurantId);
  return editorPageData(rest.id, event.params.campaignId, event.url.origin);
};

export const actions: Actions = broadcastActions({
  resolve: (event) => requireMembership(event, event.params.restaurantId ?? ''),
  basePath: (event) => `/dashboard/${event.params.restaurantId ?? ''}/broadcasts`,
  // '' for an unsaved draft, so `save` creates rather than tries to update.
  campaignId: (event) => (event.params.campaignId === NEW ? '' : (event.params.campaignId ?? ''))
});
