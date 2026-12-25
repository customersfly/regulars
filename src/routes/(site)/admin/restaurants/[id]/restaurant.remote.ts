import { form, getRequestEvent, query } from '$app/server';
import * as v from 'valibot';
import { formatPhone } from '#lib/format.js';
import { requireRestaurantById } from '#lib/server/guards.js';
import * as members from '#lib/server/members.js';
import { isPlacesConfigured } from '#lib/server/places.js';
import { refuse } from '#lib/server/refuse.js';
import {
  setPaused,
  setupGaps,
  updateRestaurant,
  type StoredSettings,
} from '#lib/server/restaurants.js';
import { BATCH_BUDGET_MS, resumeRuns } from '#lib/server/runs.js';

const text = v.optional(v.string(), '');
// The restaurant a form belongs to, posted by `.for(restaurant.id)` and checked by the guard.
const id = v.pipe(v.string(), v.minLength(1));

/** The provisioning facts as the settings form shows them. */
const shown = (r: StoredSettings) => ({
  name: r.name,
  timezone: r.timezone,
  address: r.address ?? '',
  googlePlaceId: r.googlePlaceId ?? '',
  googleReviewUrl: r.googleReviewUrl ?? '',
  redemption: r.redemption,
  orderingUrl: r.orderingUrl ?? '',
  // As people read it, the owner's settings too; stored as E.164.
  orderingPhone: formatPhone(r.orderingPhone ?? ''),
});

/** The overview: owners, setup and the provisioning facts the settings form edits. */
export const getOverview = query(id, async (restaurantId) => {
  const r = await requireRestaurantById(restaurantId);
  const owners = await members.listOwners(r.id);
  return {
    restaurant: {
      id: r.id,
      slug: r.slug,
      isDemo: r.isDemo,
      paused: r.pausedAt !== null,
      ...shown(r),
    },
    owners,
    setup: setupGaps(r, owners.length > 0),
    timezones: Intl.supportedValuesOf('timeZone'),
    placesEnabled: isPlacesConfigured(),
  };
});

/** The provisioning facts. The slug is not among them: printed codes point at it. */
export const saveSettings = form(
  v.object({
    id,
    name: text,
    timezone: text,
    address: text,
    googlePlaceId: text,
    googleReviewUrl: text,
    redemption: text,
    orderingUrl: text,
    orderingPhone: text,
  }),
  async ({ id: restaurantId, ...input }, issue) => {
    const r = await requireRestaurantById(restaurantId);
    const outcome = await updateRestaurant(r.id, input);
    if ('problems' in outcome) refuse(issue, outcome.problems);
    // What was stored, so the page's fields can settle on it.
    return shown(outcome.stored);
  },
);

/** The state asked for, never a flip: a stale tab must not resume a paused restaurant. */
export const setPause = form(
  v.object({ id, paused: v.picklist(['true', 'false']) }),
  async ({ id: restaurantId, paused }) => {
    const r = await requireRestaurantById(restaurantId);
    await setPaused(r.id, paused === 'true');
    // One-time campaigns that were sending carry on where the pause stopped them.
    if (paused === 'false') {
      await resumeRuns(r.id, {
        origin: getRequestEvent().url.origin,
        deadline: Date.now() + BATCH_BUDGET_MS,
      });
    }
  },
);

/** Gives this restaurant to an owner, creating their account if they have none. */
export const inviteOwner = form(
  v.object({ id, name: text, email: text }),
  async ({ id: restaurantId, ...input }, issue) => {
    const r = await requireRestaurantById(restaurantId);
    const origin = new URL(getRequestEvent().request.url).origin;
    const outcome = await members.inviteOwner(r, input, origin);
    if ('problems' in outcome) refuse(issue, outcome.problems);
    return { email: outcome.email, emailSent: outcome.emailSent };
  },
);

/** Ends one owner's access here. Their account and other restaurants stay. */
export const removeOwner = form(
  v.object({ id, userId: v.pipe(v.string(), v.minLength(1)) }),
  async ({ id: restaurantId, userId }) => {
    const r = await requireRestaurantById(restaurantId);
    return { email: await members.removeOwner(r.id, userId) };
  },
);
