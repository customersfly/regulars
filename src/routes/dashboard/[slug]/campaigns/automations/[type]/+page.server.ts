import { restaurantOf } from '$lib/server/access';
import {
  automationActions,
  automationPageData,
  automationTypeFrom
} from '$lib/server/automation-routes';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event.locals);
  const type = automationTypeFrom(event.params.type);
  return automationPageData(rest, type, event.url.origin);
};

export const actions: Actions = automationActions({
  resolve: async (event) => restaurantOf(event.locals),
  type: (event) => automationTypeFrom(event.params.type)
});
