import * as v from 'valibot';
import { error } from '@sveltejs/kit';
import { getRequestEvent, query } from '$app/server';
import { requireAdmin } from '#lib/server/access.js';
import {
  isPlacesConfigured,
  placeDetails as lookUpPlace,
  placesLookupAllowed,
  suggestPlaces as findPlaces
} from '#lib/server/places.js';
import { logError } from '#lib/server/log.js';

/**
 * The Google Places lookups behind `place-search.svelte`. The key stays on the
 * server. Signed out, `requireAdmin` answers 401 with the words the field shows.
 */

/** Unconfigured or over the limit, the lookup is refused before Google is asked. */
async function lookupAllowed(tooMany: string) {
  requireAdmin();
  if (!isPlacesConfigured()) error(503, 'Place search is not configured.');
  if (!(await placesLookupAllowed(getRequestEvent().getClientAddress()))) error(429, tooMany);
}

/** Restaurants matching what the admin has typed; nothing under two letters. */
export const suggestPlaces = query(
  v.object({ input: v.string(), sessionToken: v.string() }),
  async ({ input, sessionToken }) => {
    await lookupAllowed('Too many searches. Please try again shortly.');

    const typed = input.trim();
    if (typed.length < 2 || !sessionToken) return [];

    try {
      return await findPlaces(typed, sessionToken);
    } catch (e) {
      logError('places: suggest failed', e);
      error(502, 'Place search is unavailable right now.');
    }
  }
);

/** The picked place's details, which close the billing session. */
export const placeDetails = query(
  v.object({
    placeId: v.pipe(v.string(), v.nonEmpty()),
    sessionToken: v.pipe(v.string(), v.nonEmpty())
  }),
  async ({ placeId, sessionToken }) => {
    await lookupAllowed('Too many lookups. Please try again shortly.');

    try {
      return await lookUpPlace(placeId, sessionToken);
    } catch (e) {
      logError('places: details failed', e);
      error(502, 'Could not load that place right now.');
    }
  }
);
