import { form, getRequestEvent, query } from '$app/server';
import * as v from 'valibot';
import { listFailedSends, sendAgainReport } from '#lib/server/failed-sends.js';
import { requireRestaurantById } from '#lib/server/guards.js';

const id = v.pipe(v.string(), v.minLength(1));

/** One page of a restaurant's failed sends, newest first, searched by guest. */
export const getSends = query(
  v.object({
    id,
    q: v.optional(v.string(), ''),
    page: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 1),
  }),
  async ({ id: restaurantId, q, page }) => {
    const r = await requireRestaurantById(restaurantId);
    return { timezone: r.timezone, sends: await listFailedSends(r.id, { query: q, page }) };
  },
);

/**
 * Sends one failed row again through the normal claim path. Keyed per row with
 * `.for(message.id)`, which posts the row as `id`; the restaurant rides a hidden field. The
 * row is matched within the guarded restaurant, so an id from elsewhere is "not in this list".
 */
export const sendAgain = form(
  v.object({ id, restaurantId: id }),
  async ({ id: messageId, restaurantId }) => {
    const r = await requireRestaurantById(restaurantId);
    return sendAgainReport(r.id, messageId, getRequestEvent().url.origin);
  },
);
