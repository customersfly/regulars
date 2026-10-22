import { error } from '@sveltejs/kit';
import { getRequestEvent, query } from '$app/server';
import * as v from 'valibot';
import { requireAdmin } from '#lib/server/access.js';
import * as places from '#lib/server/places.js';
import { logError } from '#lib/server/log.js';

/** The restaurants Google matches to what has been typed so far. */
export const suggestPlaces = query(
  v.object({ input: v.string(), sessionToken: v.string() }),
  async ({ input, sessionToken }) => {
    requireAdmin();
    if (!places.isPlacesConfigured()) error(503, 'Place search is not configured.');
    if (!(await places.placesLookupAllowed(getRequestEvent().getClientAddress()))) {
      error(429, 'Too many searches. Please try again shortly.');
    }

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
export const placeDetails = query(
  v.object({ placeId: v.string(), sessionToken: v.string() }),
  async ({ placeId, sessionToken }) => {
    requireAdmin();
    if (!places.isPlacesConfigured()) error(503, 'Place search is not configured.');
    if (!(await places.placesLookupAllowed(getRequestEvent().getClientAddress()))) {
      error(429, 'Too many lookups. Please try again shortly.');
    }
    if (!placeId || !sessionToken) error(400, 'Missing place.');

    try {
      return await places.placeDetails(placeId, sessionToken);
    } catch (e) {
      logError('places: details failed', e);
      error(502, 'Could not load that place right now.');
    }
  }
);
