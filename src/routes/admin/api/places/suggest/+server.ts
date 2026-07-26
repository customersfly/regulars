import { error, json } from '@sveltejs/kit';
import { isPlacesConfigured, suggestPlaces } from '$lib/server/places';
import { consumeRateLimit } from '$lib/server/rate-limit';
import type { RequestHandler } from './$types';

// Under /admin, so the hooks guard has already established an admin session.
// The limit is not about abuse by an admin — it is a ceiling on what a hijacked
// session or a runaway keystroke loop can spend against the Places quota.
export const POST: RequestHandler = async ({ request, getClientAddress }) => {
  if (!isPlacesConfigured()) error(503, 'Place search is not configured.');
  if (!(await consumeRateLimit(`places:ip:${getClientAddress()}`, 300, 3600))) {
    error(429, 'Too many searches. Please try again shortly.');
  }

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
