import { error } from '@sveltejs/kit';
import { isPlacesConfigured, placesLookupAllowed, suggestPlaces } from '#lib/server/places.js';
import { logError } from '#lib/server/log.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, getClientAddress }) => {
  if (!isPlacesConfigured()) error(503, 'Place search is not configured.');
  if (!(await placesLookupAllowed(getClientAddress()))) {
    error(429, 'Too many searches. Please try again shortly.');
  }

  const { input, sessionToken } = (await request.json().catch(() => ({}))) as {
    input?: string;
    sessionToken?: string;
  };
  const query = (input ?? '').trim();
  if (query.length < 2 || !sessionToken) return Response.json({ suggestions: [] });

  try {
    return Response.json({ suggestions: await suggestPlaces(query, sessionToken) });
  } catch (e) {
    logError('places: suggest failed', e);
    error(502, 'Place search is unavailable right now.');
  }
};
