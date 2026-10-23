import { http, HttpResponse } from 'msw';
import { describe, expect } from 'vitest';
import { setEnv } from '../../../tests/support/env';
import { interceptRequests, PLACES_DETAILS_URL, server } from '../../../tests/support/msw';
import { exhaustRateLimit } from '../../../tests/support/rate-limit';
import { CLIENT_IP, remote } from '../../../tests/support/requests';
import { test } from '../../../tests/support/test';
import { placeDetails, suggestPlaces } from './places.remote';

// The admin's place search (remote commands): who may ask, when Google is asked, and what comes back.

interceptRequests();

const AUTOCOMPLETE_URL = /\/v1\/places:autocomplete$/;
const typed = { input: 'Fior', sessionToken: 'session-1' };

/** Google's suggestions for whatever is typed; records each request body. */
function googleSuggests(predictions: { placeId: string; main?: string; secondary?: string }[]) {
  const asked: unknown[] = [];
  server.use(
    http.post(AUTOCOMPLETE_URL, async ({ request }) => {
      asked.push(await request.json());
      return HttpResponse.json({
        suggestions: predictions.map((p) => ({
          placePrediction: {
            placeId: p.placeId,
            structuredFormat: { mainText: { text: p.main }, secondaryText: { text: p.secondary } }
          }
        }))
      });
    })
  );
  return asked;
}

describe('the Places commands', () => {
  test('answer an admin alone: 401 signed out, 403 for an owner', async ({ db: _db, owner }) => {
    setEnv({ GOOGLE_PLACES_API_KEY: 'test-places-key' });

    expect(await remote(suggestPlaces, typed)).toMatchObject({ kind: 'error', status: 401 });
    expect(await remote(placeDetails, { placeId: 'p1', sessionToken: 's' }, { user: owner })) //
      .toMatchObject({ kind: 'error', status: 403 });
  });

  test('say so without a key, and ask Google nothing for fewer than two letters', async ({
    db: _db,
    admin
  }) => {
    setEnv({ GOOGLE_PLACES_API_KEY: '' });
    expect(await remote(suggestPlaces, typed, { user: admin })).toMatchObject({
      kind: 'error',
      status: 503
    });

    setEnv({ GOOGLE_PLACES_API_KEY: 'test-places-key' });
    const asked = googleSuggests([]);
    expect(
      await remote(suggestPlaces, { input: ' F ', sessionToken: 's' }, { user: admin })
    ).toEqual({ kind: 'data', status: 200, data: [] });
    expect(asked).toEqual([]);
  });

  test('pass the typed text and the session to Google and map its predictions', async ({
    db: _db,
    admin
  }) => {
    setEnv({ GOOGLE_PLACES_API_KEY: 'test-places-key' });
    const asked = googleSuggests([
      { placeId: 'p1', main: "Fior d'Italia", secondary: 'North Beach, San Francisco' },
      { placeId: 'p2' }
    ]);

    const outcome = await remote(suggestPlaces, { ...typed, input: ' Fior ' }, { user: admin });

    expect(outcome).toEqual({
      kind: 'data',
      status: 200,
      data: [
        { placeId: 'p1', mainText: "Fior d'Italia", secondaryText: 'North Beach, San Francisco' },
        { placeId: 'p2', mainText: '', secondaryText: '' }
      ]
    });
    expect(asked).toEqual([expect.objectContaining({ input: 'Fior', sessionToken: 'session-1' })]);
  });

  test('map a picked place to the facts the form fills in, closing the session', async ({
    db: _db,
    admin
  }) => {
    setEnv({ GOOGLE_PLACES_API_KEY: 'test-places-key' });
    const asked: string[] = [];
    server.use(
      http.get(PLACES_DETAILS_URL, ({ request, params }) => {
        asked.push(`${params.placeId}?${new URL(request.url).searchParams}`);
        return HttpResponse.json({
          id: 'p1',
          displayName: { text: "Fior d'Italia" },
          formattedAddress: '2237 Mason St, San Francisco, CA',
          timeZone: { id: 'America/Los_Angeles' },
          websiteUri: 'https://fior.example',
          rating: 4.4,
          userRatingCount: 1203
        });
      })
    );

    const outcome = await remote(
      placeDetails,
      { placeId: 'p1', sessionToken: 's1' },
      { user: admin }
    );

    expect(outcome).toEqual({
      kind: 'data',
      status: 200,
      data: {
        placeId: 'p1',
        name: "Fior d'Italia",
        address: '2237 Mason St, San Francisco, CA',
        timeZone: 'America/Los_Angeles',
        reviewUrl: 'https://search.google.com/local/writereview?placeid=p1',
        websiteUri: 'https://fior.example',
        rating: 4.4,
        userRatingCount: 1203
      }
    });
    expect(asked).toEqual(['p1?sessionToken=s1']);
    expect(await remote(placeDetails, { placeId: '', sessionToken: 's1' }, { user: admin })) //
      .toMatchObject({ kind: 'error', status: 400 });
  });

  test('stop at the lookup budget, before Google is asked', async ({ db: _db, admin }) => {
    setEnv({ GOOGLE_PLACES_API_KEY: 'test-places-key' });
    const asked = googleSuggests([]);
    await exhaustRateLimit(`places:ip:${CLIENT_IP}`);

    expect(await remote(suggestPlaces, typed, { user: admin })).toMatchObject({
      kind: 'error',
      status: 429
    });
    expect(asked).toEqual([]);
  });

  test('report a Google failure as the search being unavailable', async ({ db: _db, admin }) => {
    setEnv({ GOOGLE_PLACES_API_KEY: 'test-places-key' });
    server.use(http.post(AUTOCOMPLETE_URL, () => new HttpResponse('down', { status: 500 })));

    expect(await remote(suggestPlaces, typed, { user: admin })).toMatchObject({
      kind: 'error',
      status: 502,
      message: 'Place search is unavailable right now.'
    });
  });
});
