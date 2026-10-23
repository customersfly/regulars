import { GOOGLE_PLACES_API_KEY } from '$app/env/private';
import { consumeRateLimit } from './rate-limit';

/**
 * Google Places (New). The key stays on the server; the browser asks through
 * the remote commands beside `place-search.svelte`. With no key, provisioning degrades to typing
 * the details in by hand and review counts stop refreshing.
 */

const AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
const DETAILS_URL = 'https://places.googleapis.com/v1/places';

export function isPlacesConfigured(): boolean {
  return Boolean(GOOGLE_PLACES_API_KEY);
}

/**
 * Whether the admin's lookup endpoints may make one more call. They sit under
 * /admin, so the limits are not about abuse by an admin: per-IP is a ceiling
 * on what a runaway keystroke loop can do, and the daily global is the hard
 * spend cap every metered API here carries (compare sms:global). Places bills
 * per session, so this is what bounds the bill if a session is ever hijacked.
 */
export async function placesLookupAllowed(ip: string): Promise<boolean> {
  return (
    (await consumeRateLimit(`places:ip:${ip}`, 300, 3600)) &&
    (await consumeRateLimit('places:global', 2000, 86_400))
  );
}

export interface PlaceSuggestion {
  placeId: string;
  /** The business name, e.g. "Fior d'Italia". */
  mainText: string;
  /** Address line under it, disambiguating same-named restaurants. */
  secondaryText: string;
}

export interface PlaceDetails {
  placeId: string;
  name: string;
  address: string;
  /** IANA identifier, e.g. "America/Los_Angeles". Empty when Google has none. */
  timeZone: string;
  reviewUrl: string;
  /** The listing's own website — a starting point for the ordering-site URL. */
  websiteUri: string;
  rating: number | null;
  userRatingCount: number | null;
}

/** Opens Google's "write a review" box. Constructed, since Places only returns a URI for viewing a place. */
function reviewUrlForPlace(placeId: string): string {
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
}

async function callPlaces(url: string, fieldMask: string, body?: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      'X-Goog-Api-Key': GOOGLE_PLACES_API_KEY,
      'X-Goog-FieldMask': fieldMask,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    // A hung request would stall the rest of the cron run.
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) {
    // Google puts the useful part (bad key, disabled API, malformed request) in the body.
    const detail = await response.text().catch(() => '');
    throw new Error(`places ${response.status}: ${detail.slice(0, 300)}`);
  }
  return response.json();
}

/**
 * Restaurant suggestions for what the admin has typed. `sessionToken` groups the
 * keystrokes and the details lookup into one billable session: same token throughout, fresh afterwards.
 */
export async function suggestPlaces(
  input: string,
  sessionToken: string
): Promise<PlaceSuggestion[]> {
  const data = (await callPlaces(
    AUTOCOMPLETE_URL,
    'suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat',
    {
      input,
      sessionToken,
      includedPrimaryTypes: ['restaurant'],
      includedRegionCodes: ['us']
    }
  )) as {
    suggestions?: {
      placePrediction?: {
        placeId?: string;
        structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
      };
    }[];
  };

  return (data.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p): p is NonNullable<typeof p> => Boolean(p?.placeId))
    .map((p) => ({
      placeId: p.placeId as string,
      mainText: p.structuredFormat?.mainText?.text ?? '',
      secondaryText: p.structuredFormat?.secondaryText?.text ?? ''
    }));
}

/** Details for the place the admin picked, closing the billing session. */
export async function placeDetails(placeId: string, sessionToken: string): Promise<PlaceDetails> {
  const url = `${DETAILS_URL}/${encodeURIComponent(placeId)}?sessionToken=${encodeURIComponent(sessionToken)}`;
  const data = (await callPlaces(
    url,
    'id,displayName,formattedAddress,timeZone,websiteUri,rating,userRatingCount'
  )) as {
    id?: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    timeZone?: { id?: string };
    websiteUri?: string;
    rating?: number;
    userRatingCount?: number;
  };

  const id = data.id ?? placeId;
  return {
    placeId: id,
    name: data.displayName?.text ?? '',
    address: data.formattedAddress ?? '',
    timeZone: data.timeZone?.id ?? '',
    reviewUrl: reviewUrlForPlace(id),
    websiteUri: data.websiteUri ?? '',
    rating: data.rating ?? null,
    userRatingCount: data.userRatingCount ?? null
  };
}

/**
 * Review figures for the scheduled refresh. Separate from `placeDetails`, which
 * is half of a billing session a background refresh must not invent. The fields
 * are Enterprise-tier, so this is only reached from a scheduled, throttled
 * caller, never a page load.
 */
export async function placeReviewStats(
  placeId: string
): Promise<{ rating: number | null; userRatingCount: number | null }> {
  const data = (await callPlaces(
    `${DETAILS_URL}/${encodeURIComponent(placeId)}`,
    'id,rating,userRatingCount'
  )) as { rating?: number; userRatingCount?: number };
  return { rating: data.rating ?? null, userRatingCount: data.userRatingCount ?? null };
}
