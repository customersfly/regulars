import { error } from '@sveltejs/kit';
import { isPlacesConfigured, placeDetails, placesLookupAllowed } from '#lib/server/places.js';
import { logError } from '#lib/server/log.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, getClientAddress }) => {
  if (!isPlacesConfigured()) error(503, 'Place search is not configured.');
  if (!(await placesLookupAllowed(getClientAddress()))) {
    error(429, 'Too many lookups. Please try again shortly.');
  }

  const { placeId, sessionToken } = (await request.json().catch(() => ({}))) as {
    placeId?: string;
    sessionToken?: string;
  };
  if (!placeId || !sessionToken) error(400, 'Missing place.');

  try {
    return Response.json(await placeDetails(placeId, sessionToken));
  } catch (e) {
    logError('places: details failed', e);
    error(502, 'Could not load that place right now.');
  }
};
