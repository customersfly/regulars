import { error, json } from '@sveltejs/kit';
import { isPlacesConfigured, placesLookupAllowed, suggestPlaces } from '$lib/server/places';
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
  if (query.length < 2 || !sessionToken) return json({ suggestions: [] });

  try {
    return json({ suggestions: await suggestPlaces(query, sessionToken) });
  } catch (e) {
    console.error(`places: suggest failed: ${e instanceof Error ? e.message : e}`);
    error(502, 'Place search is unavailable right now.');
  }
};
