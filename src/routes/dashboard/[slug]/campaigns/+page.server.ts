import { restaurantOf } from '$lib/server/access';
import { broadcastActions, listPageData } from '$lib/server/broadcast-routes';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event.locals);
  return listPageData(rest);
};

export const actions: Actions = broadcastActions({
  resolve: async (event) => restaurantOf(event.locals),
  basePath: (event) => `/dashboard/${event.params.slug ?? ''}/campaigns`,
  campaignId: () => ''
});
