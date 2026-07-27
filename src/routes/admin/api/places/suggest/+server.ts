import { error, json } from '@sveltejs/kit';
import { isPlacesConfigured, suggestPlaces } from '$lib/server/places';
import { consumeRateLimit } from '$lib/server/rate-limit';
import type { RequestHandler } from './$types';

// Under /admin, so the hooks guard has already established an admin session.
// The limits are not about abuse by an admin — per-IP is a ceiling on what a
// runaway keystroke loop can do, and the daily global is the hard spend cap
// every metered API here carries (compare sms:demo:global): Places bills per
// session, so this is what bounds the bill if a session is ever hijacked.
export const POST: RequestHandler = async ({ request, getClientAddress }) => {
  if (!isPlacesConfigured()) error(503, 'Place search is not configured.');
  const allowed =
    (await consumeRateLimit(`places:ip:${getClientAddress()}`, 300, 3600)) &&
    (await consumeRateLimit('places:global', 2000, 86_400));
  if (!allowed) error(429, 'Too many searches. Please try again shortly.');

  const { input, sessionToken } = (await request.json()) as {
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
