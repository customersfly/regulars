import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setEnv } from '../../tests/support/env.ts';
import { isPlacesConfigured, placeDetails, suggestPlaces } from './places.ts';

// Google, answered here: the spec never leaves the process.
const seen: { url: string; mask: string | null; key: string | null; body: unknown }[] = [];
const google = setupServer(
  http.post('https://places.googleapis.com/v1/places:autocomplete', async ({ request }) => {
    seen.push(heard(request, await request.json()));
    return HttpResponse.json({
      suggestions: [
        {
          placePrediction: {
            placeId: 'abc',
            structuredFormat: {
              mainText: { text: 'Luigi’s' },
              secondaryText: { text: 'Maple Hollow, ST' },
            },
          },
        },
        // A query prediction carries no place and is dropped.
        { queryPrediction: { text: { text: 'luigis near me' } } },
      ],
    });
  }),
  http.get('https://places.googleapis.com/v1/places/:id', ({ request }) => {
    seen.push(heard(request, null));
    return HttpResponse.json({
      id: 'abc',
      displayName: { text: 'Luigi’s' },
      formattedAddress: '1 Main St, Maple Hollow, ST',
      timeZone: { id: 'America/New_York' },
      rating: 4.6,
      userRatingCount: 120,
    });
  }),
);

function heard(request: Request, body: unknown) {
  return {
    url: request.url,
    mask: request.headers.get('x-goog-fieldmask'),
    key: request.headers.get('x-goog-api-key'),
    body,
  };
}

beforeAll(() => google.listen({ onUnhandledFrame: 'error' }));
afterEach(() => google.resetHandlers());
afterAll(() => google.close());
beforeEach(() => {
  seen.length = 0;
  setEnv({ GOOGLE_PLACES_API_KEY: 'test-key' });
});

describe('places', () => {
  it('is off without a key', () => {
    setEnv({ GOOGLE_PLACES_API_KEY: '' });
    expect(isPlacesConfigured()).toBe(false);
  });

  it('suggests restaurants within one session and a tight field mask', async () => {
    expect(await suggestPlaces('luigi', 'session-1')).toEqual([
      { placeId: 'abc', mainText: 'Luigi’s', secondaryText: 'Maple Hollow, ST' },
    ]);
    expect(seen[0]).toMatchObject({
      key: 'test-key',
      mask: 'suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat',
      body: { input: 'luigi', sessionToken: 'session-1', includedPrimaryTypes: ['restaurant'] },
    });
  });

  it('closes the session with the details an operator then confirms', async () => {
    expect(await placeDetails('abc', 'session-1')).toEqual({
      placeId: 'abc',
      name: 'Luigi’s',
      address: '1 Main St, Maple Hollow, ST',
      timeZone: 'America/New_York',
      reviewUrl: 'https://search.google.com/local/writereview?placeid=abc',
      websiteUri: '',
      rating: 4.6,
      userRatingCount: 120,
    });
    expect(new URL(seen[0].url).searchParams.get('sessionToken')).toBe('session-1');
    expect(seen[0].mask).toBe(
      'id,displayName,formattedAddress,timeZone,websiteUri,rating,userRatingCount',
    );
  });

  it('throws with Google’s reason on a refusal', async () => {
    google.use(
      http.post('https://places.googleapis.com/v1/places:autocomplete', () =>
        HttpResponse.json({ error: { message: 'API key not valid' } }, { status: 400 }),
      ),
    );
    await expect(suggestPlaces('luigi', 's')).rejects.toThrow(/400.*API key not valid/);
  });
});
