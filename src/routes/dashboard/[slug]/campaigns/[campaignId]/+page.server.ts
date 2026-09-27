import { restaurantOf } from '$lib/server/access';
import { broadcastActions, editorPageData, NEW } from '$lib/server/broadcast-routes';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event.locals);
  return editorPageData(rest, event.params.campaignId, event.url.origin);
};

export const actions: Actions = broadcastActions({
  resolve: async (event) => restaurantOf(event.locals),
  basePath: (event) => `/dashboard/${event.params.slug ?? ''}/campaigns`,
  // '' for an unsaved draft, so `save` creates rather than tries to update.
  campaignId: (event) => (event.params.campaignId === NEW ? '' : (event.params.campaignId ?? ''))
});
