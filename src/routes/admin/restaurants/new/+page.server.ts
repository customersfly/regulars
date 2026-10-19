import { isPlacesConfigured } from '#lib/server/places.js';
import { LOGO_ACCEPT_ATTR } from '#lib/server/uploads.js';
import type { PageServerLoad } from './$types';

/** The create form's write is `createRestaurant` in `create.remote.ts`. */
export const load: PageServerLoad = () => ({
  placesEnabled: isPlacesConfigured(),
  timezones: Intl.supportedValuesOf('timeZone'),
  logoAccept: LOGO_ACCEPT_ATTR
});
