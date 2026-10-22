import { error } from '@sveltejs/kit';
import { command, getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { requireAdmin } from '#lib/server/access.js';
import * as places from '#lib/server/places.js';
import { logError } from '#lib/server/log.js';

/*
 * Commands, not queries: Kit caches a query by its argument and refreshes every
 * cached one after any form succeeds, which would replay each keystroke's
 * lookup against Google, outside its billing session, and keep a failed one.
 */

/** A configured key, and one more call within the lookup budget. */
async function admitted(limitMessage: string) {
  if (!places.isPlacesConfigured()) error(503, 'Place search is not configured.');
  if (!(await places.placesLookupAllowed(getRequestEvent().getClientAddress()))) {
    error(429, limitMessage);
  }
}

/** The restaurants Google matches to what has been typed so far. */
export const suggestPlaces = command(
  v.object({ input: v.string(), sessionToken: v.string() }),
  async ({ input, sessionToken }) => {
    requireAdmin();
    await admitted('Too many searches. Please try again shortly.');

    const typed = input.trim();
    if (typed.length < 2 || !sessionToken) return [];

    try {
      return await places.suggestPlaces(typed, sessionToken);
    } catch (e) {
      logError('places: suggest failed', e);
      error(502, 'Place search is unavailable right now.');
    }
  }
);

/** The details of the place picked, which close the billing session. */
export const placeDetails = command(
  v.object({ placeId: v.string(), sessionToken: v.string() }),
  async ({ placeId, sessionToken }) => {
    requireAdmin();
    await admitted('Too many lookups. Please try again shortly.');
    if (!placeId || !sessionToken) error(400, 'Missing place.');

    try {
      return await places.placeDetails(placeId, sessionToken);
    } catch (e) {
      logError('places: details failed', e);
      error(502, 'Could not load that place right now.');
    }
  }
);
