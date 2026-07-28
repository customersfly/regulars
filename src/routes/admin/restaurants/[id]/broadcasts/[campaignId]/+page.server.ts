import { restaurantFromParams } from '$lib/server/admin-routes';
import { broadcastActions, editorPageData, NEW } from '$lib/server/broadcast-routes';
import type { Actions, PageServerLoad } from './$types';

const base = (id: string) => `/admin/restaurants/${id}/broadcasts`;

export const load: PageServerLoad = async (event) => {
  const rest = await restaurantFromParams(event);
  return {
    restaurantId: rest.id,
    ...(await editorPageData(rest.id, event.params.campaignId, event.url.origin))
  };
};

export const actions: Actions = broadcastActions({
  resolve: restaurantFromParams,
  basePath: (event) => base(event.params.id ?? ''),
  // '' for an unsaved draft, so `save` creates rather than tries to update.
  campaignId: (event) => (event.params.campaignId === NEW ? '' : (event.params.campaignId ?? ''))
});
