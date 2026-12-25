import { GOOGLE_PLACES_API_KEY } from '$app/env/private';
import { clientKey } from '#lib/server/client-address.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';

/**
 * Google Places API (New). The key stays on the server; the console asks through remote
 * commands. With no key, a restaurant's details are typed in by hand and review counts stop
 * refreshing. Field masks name only what is read: Google bills by the fields asked for.
 */

const AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
const DETAILS_URL = 'https://places.googleapis.com/v1/places';

export function isPlacesConfigured(): boolean {
  return Boolean(GOOGLE_PLACES_API_KEY);
}

/**
 * One more lookup within budget. Per IP is a ceiling on a runaway keystroke loop; the daily
 * global is the spend cap every metered API here carries.
 */
export async function placesLookupAllowed(ip: string): Promise<boolean> {
  return (
    (await consumeRateLimit(`places:ip:${clientKey(ip)}`, 300, 3600)) &&
    (await consumeRateLimit('places:global', 2000, 86_400))
  );
}

export interface PlaceSuggestion {
  placeId: string;
  /** The business name. */
  mainText: string;
  /** The address line under it, telling same-named places apart. */
  secondaryText: string;
}

export interface PlaceDetails {
  placeId: string;
  name: string;
  address: string;
  /** IANA zone; empty when Google has none. */
  timeZone: string;
  reviewUrl: string;
  /** The listing's website: a starting point for the ordering site, never an overwrite. */
  websiteUri: string;
  rating: number | null;
  userRatingCount: number | null;
}

/** Opens Google's "write a review" box; Places returns only a URL for viewing a place. */
export function reviewUrlForPlace(placeId: string): string {
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
}

async function callPlaces(url: string, fieldMask: string, body?: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      'X-Goog-Api-Key': GOOGLE_PLACES_API_KEY,
      'X-Goog-FieldMask': fieldMask,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    // Google says what is wrong (bad key, API disabled) in the body.
    const detail = await response.text().catch(() => '');
    throw new Error(`places ${response.status}: ${detail.slice(0, 300)}`);
  }
  return response.json();
}

/**
 * Restaurants matching what has been typed. `sessionToken` ties the keystrokes and the details
 * lookup into one billed session: the same token throughout, a fresh one after.
 */
export async function suggestPlaces(
  input: string,
  sessionToken: string,
): Promise<PlaceSuggestion[]> {
  const data = (await callPlaces(
    AUTOCOMPLETE_URL,
    'suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat',
    { input, sessionToken, includedPrimaryTypes: ['restaurant'] },
  )) as {
    suggestions?: {
      placePrediction?: {
        placeId?: string;
        structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
      };
    }[];
  };
  return (data.suggestions ?? []).flatMap(({ placePrediction: p }) =>
    p?.placeId
      ? [
          {
            placeId: p.placeId,
            mainText: p.structuredFormat?.mainText?.text ?? '',
            secondaryText: p.structuredFormat?.secondaryText?.text ?? '',
          },
        ]
      : [],
  );
}

/** The picked place's details, which close the billing session. */
export async function placeDetails(placeId: string, sessionToken: string): Promise<PlaceDetails> {
  const url = `${DETAILS_URL}/${encodeURIComponent(placeId)}?sessionToken=${encodeURIComponent(sessionToken)}`;
  const data = (await callPlaces(
    url,
    'id,displayName,formattedAddress,timeZone,websiteUri,rating,userRatingCount',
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
    userRatingCount: data.userRatingCount ?? null,
  };
}

/**
 * Review figures for the scheduled snapshot. Outside any session, so it never borrows one a
 * person opened.
 */
export async function placeReviewStats(
  placeId: string,
): Promise<{ rating: number | null; userRatingCount: number | null }> {
  const data = (await callPlaces(
    `${DETAILS_URL}/${encodeURIComponent(placeId)}`,
    'id,rating,userRatingCount',
  )) as { rating?: number; userRatingCount?: number };
  return { rating: data.rating ?? null, userRatingCount: data.userRatingCount ?? null };
}
