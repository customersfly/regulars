import { error, json } from '@sveltejs/kit';
import { isPlacesConfigured, placeDetails } from '$lib/server/places';
import { consumeRateLimit } from '$lib/server/rate-limit';
import type { RequestHandler } from './$types';

// Same limit structure as suggest/ — see the comment there.
export const POST: RequestHandler = async ({ request, getClientAddress }) => {
  if (!isPlacesConfigured()) error(503, 'Place search is not configured.');
  const allowed =
    (await consumeRateLimit(`places:ip:${getClientAddress()}`, 300, 3600)) &&
    (await consumeRateLimit('places:global', 2000, 86_400));
  if (!allowed) error(429, 'Too many lookups. Please try again shortly.');

  const { placeId, sessionToken } = (await request.json()) as {
    placeId?: string;
    sessionToken?: string;
  };
  if (!placeId || !sessionToken) error(400, 'Missing place.');

  try {
    return json(await placeDetails(placeId, sessionToken));
  } catch (e) {
    console.error(`places: details failed: ${e instanceof Error ? e.message : e}`);
    error(502, 'Could not load that place right now.');
  }
};
