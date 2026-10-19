import { restaurantOf } from '#lib/server/access.js';
import { parsePage } from '#lib/server/admin-lists.js';
import { listFailedSends } from '#lib/server/retries.js';
import type { PageServerLoad } from './$types';

/** A row's retry is the remote form in `sends.remote.ts`. */
export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event);
  return { sends: await listFailedSends(rest.id, parsePage(event.url)) };
};
