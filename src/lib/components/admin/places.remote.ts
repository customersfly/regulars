import { error } from '@sveltejs/kit';
import { command, getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { errorCode } from '#lib/server/error-code.js';
import { requireAdmin } from '#lib/server/guards.js';
import * as places from '#lib/server/places.js';

// Commands, not queries: Kit caches a query by its argument and refreshes every cached one
// after any form succeeds, which would replay each keystroke's lookup outside its session.

/** An admin, a configured key, and one more call within the lookup budget. */
async function admitted(limitMessage: string) {
  requireAdmin();
  if (!places.isPlacesConfigured()) error(503, 'Place search is not configured.');
  if (!(await places.placesLookupAllowed(getRequestEvent().getClientAddress()))) {
    error(429, limitMessage);
  }
}

/** The restaurants Google matches to what has been typed so far. */
export const suggestPlaces = command(
  v.object({ input: v.string(), sessionToken: v.string() }),
  async ({ input, sessionToken }) => {
    await admitted('Too many searches. Try again in a few minutes.');
    const typed = input.trim();
    if (typed.length < 2 || !sessionToken) return [];
    try {
      return await places.suggestPlaces(typed, sessionToken);
    } catch (e) {
      console.error(`places: suggest failed: ${errorCode(e)}`);
      error(502, 'Place search is unavailable right now. Fill in the fields by hand.');
    }
  },
);

/** The details of the place picked, which close the billing session. */
export const placeDetails = command(
  v.object({ placeId: v.pipe(v.string(), v.minLength(1)), sessionToken: v.string() }),
  async ({ placeId, sessionToken }) => {
    await admitted('Too many lookups. Try again in a few minutes.');
    try {
      return await places.placeDetails(placeId, sessionToken);
    } catch (e) {
      console.error(`places: details failed: ${errorCode(e)}`);
      error(502, 'That place could not be loaded just now. Fill in the fields by hand.');
    }
  },
);
