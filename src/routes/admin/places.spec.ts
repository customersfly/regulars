import { http, HttpResponse } from 'msw';
import { describe, expect } from 'vitest';
import { setEnv } from '../../tests/support/env';
import { interceptRequests, PLACES_DETAILS_URL, server } from '../../tests/support/msw';
import { exhaustRateLimit } from '../../tests/support/rate-limit';
import { remote } from '../../tests/support/requests';
import { test as base } from '../../tests/support/test';
import { placeDetails, suggestPlaces } from './places.remote';

// The lookups against a fake Google: who may ask, when nothing is asked, and
// what the field is told when Google fails. The mapping of Google's answer is
// places.ts's own; here it is only passed through.

interceptRequests();

/** Matched as a pattern: msw would read the colon in `places:autocomplete` as a path parameter. */
const AUTOCOMPLETE = /^https:\/\/places\.googleapis\.com\/v1\/places:autocomplete$/;

/**
 * A database test on a deployment with a Places key, which `.env.test` leaves
 * blank. Not `auto`: an auto fixture is built before setup.ts's `resetEnv`.
 */
const test = base.extend<{ places: void }>({
  places: async ({ db: _db }, use) => {
    setEnv({ GOOGLE_PLACES_API_KEY: 'test-places-key' });
    await use();
  }
});

const SEARCH = { input: 'sole', sessionToken: 'session-1' };
const PICK = { placeId: 'place-1', sessionToken: 'session-1' };

describe('suggestPlaces', () => {
  test('passes on what Google suggests', async ({ admin, places: _places }) => {
    server.use(
      http.post(AUTOCOMPLETE, () =>
        HttpResponse.json({
          suggestions: [
            {
              placePrediction: {
                placeId: 'place-1',
                structuredFormat: {
                  mainText: { text: 'Trattoria Sole' },
                  secondaryText: { text: 'Belmont, MA' }
                }
              }
            }
          ]
        })
      )
    );

    expect(await remote(suggestPlaces, SEARCH, { user: admin })).toMatchObject({
      kind: 'data',
      data: [{ placeId: 'place-1', mainText: 'Trattoria Sole', secondaryText: 'Belmont, MA' }]
    });
  });

  // Nothing is registered with msw, so a call to Google would fail the test.
  test('asks Google nothing for fewer than two letters', async ({ admin, places: _places }) => {
    expect(await remote(suggestPlaces, { ...SEARCH, input: ' s ' }, { user: admin })).toEqual({
      kind: 'data',
      status: 200,
      data: []
    });
  });

  test('says the search is unavailable when Google fails', async ({ admin, places: _places }) => {
    server.use(http.post(AUTOCOMPLETE, () => new HttpResponse('down', { status: 500 })));

    expect(await remote(suggestPlaces, SEARCH, { user: admin })).toEqual({
      kind: 'error',
      status: 502,
      message: 'Place search is unavailable right now.'
    });
  });
});

describe('placeDetails', () => {
  test('passes on the picked place', async ({ admin, places: _places }) => {
    server.use(
      http.get(PLACES_DETAILS_URL, ({ params }) =>
        HttpResponse.json({ id: params.placeId, displayName: { text: 'Trattoria Sole' } })
      )
    );

    expect(await remote(placeDetails, PICK, { user: admin })).toMatchObject({
      kind: 'data',
      data: { placeId: 'place-1', name: 'Trattoria Sole' }
    });
  });

  test('says the place could not load when Google fails', async ({ admin, places: _places }) => {
    server.use(http.get(PLACES_DETAILS_URL, () => new HttpResponse('down', { status: 500 })));

    expect(await remote(placeDetails, PICK, { user: admin })).toEqual({
      kind: 'error',
      status: 502,
      message: 'Could not load that place right now.'
    });
  });
});

// One table for both: each refusal comes before Google is asked, and msw has no handler.
describe('the Places lookups', () => {
  const LOOKUPS = [
    ['suggestions', suggestPlaces, SEARCH],
    ['details', placeDetails, PICK]
  ] as const;

  /** Either lookup, called as `user`; the two differ only in their argument. */
  const ask = (fn: unknown, input: unknown, user?: unknown) =>
    remote(fn as typeof suggestPlaces, input as typeof SEARCH, { user });

  test.for(LOOKUPS)(
    'answers a signed-out %s lookup 401, with what the field shows',
    async ([, fn, input], { places: _places }) => {
      expect(await ask(fn, input)).toEqual({
        kind: 'error',
        status: 401,
        message: 'Your session has expired. Reload the page and sign in again.'
      });
    }
  );

  test.for(LOOKUPS)('refuses an owner %s', async ([, fn, input], { owner, places: _places }) => {
    expect(await ask(fn, input, owner)).toMatchObject({ kind: 'error', status: 403 });
  });

  test.for(LOOKUPS)('refuses %s without a Places key', async ([, fn, input], { admin }) => {
    expect(await ask(fn, input, admin)).toMatchObject({ kind: 'error', status: 503 });
  });

  test.for(LOOKUPS)(
    'refuses %s once the day’s lookups are spent',
    async ([, fn, input], { admin, places: _places }) => {
      await exhaustRateLimit('places:global');

      expect(await ask(fn, input, admin)).toMatchObject({ kind: 'error', status: 429 });
    }
  );
});
