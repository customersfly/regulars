import { requireOwnerRestaurant } from '$lib/server/owner';
import { broadcastActions, editorPageData, NEW } from '$lib/server/broadcast-routes';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = await requireOwnerRestaurant(event);
  return editorPageData(rest.id, event.params.campaignId, event.url.origin);
};

export const actions: Actions = broadcastActions({
  resolve: requireOwnerRestaurant,
  basePath: () => '/dashboard/broadcasts',
  // '' for an unsaved draft, so `save` creates rather than tries to update.
  campaignId: (event) => (event.params.campaignId === NEW ? '' : (event.params.campaignId ?? ''))
});
