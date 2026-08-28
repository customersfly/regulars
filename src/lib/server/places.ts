import { env } from '$env/dynamic/private';

/**
 * Google Places (New). Two callers, deliberately separate: `placeDetails` fills
 * in a restaurant while an admin provisions it, and `placeReviewStats` refreshes
 * Google review counts on the schedule, reached through the place ID that
 * provisioning stored (functional spec §6).
 *
 * The API key stays on the server — the browser talks to our own
 * /admin/api/places/* endpoints, which sit behind the admin guard.
 *
 * With no key configured, provisioning degrades to typing the details in by
 * hand, and review counts simply stop refreshing. Neither breaks.
 */

const AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
const DETAILS_URL = 'https://places.googleapis.com/v1/places';

export function isPlacesConfigured(): boolean {
  return Boolean(env.GOOGLE_PLACES_API_KEY);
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

/**
 * The link that opens Google's "write a review" box for a place. Constructed
 * rather than fetched — Places returns a maps URI for *viewing* a place, which
 * is not what a review request wants to send a guest to.
 */
export function reviewUrlForPlace(placeId: string): string {
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;
}

async function callPlaces(url: string, fieldMask: string, body?: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      'X-Goog-Api-Key': env.GOOGLE_PLACES_API_KEY ?? '',
      'X-Goog-FieldMask': fieldMask,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    // A hung request here would stall whatever is waiting on it — for the
    // scheduled refresh that is the rest of the cron run.
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) {
    // Google puts the useful part in the body; the status alone rarely says
    // whether it's a bad key, a disabled API or a malformed request.
    const detail = await response.text().catch(() => '');
    throw new Error(`places ${response.status}: ${detail.slice(0, 300)}`);
  }
  return response.json();
}

/**
 * Restaurant suggestions for what the admin has typed so far. `sessionToken`
 * groups the keystrokes and the eventual details lookup into one billable
 * session, so it must be the same token throughout and fresh afterwards.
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
      // Restaurants only — this form provisions restaurants, and unfiltered
      // results bury the right answer under shops and streets.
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
 * Just the review figures for a place, for the scheduled refresh.
 *
 * Separate from `placeDetails` rather than a parameter on it, because that call
 * is one half of an Autocomplete *billing session*: its `sessionToken` groups an
 * admin's keystrokes and their final lookup into a single charge. A background
 * refresh has no session and must not invent one.
 *
 * `rating` and `userRatingCount` are Enterprise-tier fields, so every call here
 * is metered. This may only be reached from a scheduled, throttled caller —
 * never from a page load, where each viewer would cost a request.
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
