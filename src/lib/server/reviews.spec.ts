import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, expect } from 'vitest';
import { setEnv } from '../../tests/support/env.ts';
import { makeRestaurant } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { reviewCountEntry } from './db/schema.ts';
import { snapshotReviewCounts } from './reviews.ts';

// The daily review-count snapshot, with Google answered in-process.

let calls = 0;
const google = setupServer(
  http.get('https://places.googleapis.com/v1/places/:id', () => {
    calls += 1;
    return HttpResponse.json({ id: 'abc', rating: 4.6, userRatingCount: 120 + calls });
  }),
);
beforeAll(() => google.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  google.resetHandlers();
  calls = 0;
});
afterAll(() => google.close());

const readings = () => db().select().from(reviewCountEntry);

test('reads nothing without a Places key', async ({ db: _db }) => {
  setEnv({ GOOGLE_PLACES_API_KEY: '' });
  await makeRestaurant({ googlePlaceId: 'abc' });

  expect(await snapshotReviewCounts(new Date())).toMatchObject({ written: 0, unconfigured: 1 });
  expect(calls).toBe(0);
});

test('takes one reading per restaurant-local day', async ({ db: _db }) => {
  setEnv({ GOOGLE_PLACES_API_KEY: 'test-key' });
  await makeRestaurant({ googlePlaceId: 'abc', timezone: 'America/New_York' });
  await makeRestaurant({ googlePlaceId: null });
  // 11pm on the 21st in New York, then an hour later, which is the 22nd there.
  const late = new Date('2026-07-22T03:00:00Z');

  expect(await snapshotReviewCounts(late)).toMatchObject({ written: 1 });
  expect(await snapshotReviewCounts(new Date('2026-07-22T03:30:00Z'))).toMatchObject({ due: 0 });
  expect(await snapshotReviewCounts(new Date('2026-07-22T04:00:00Z'))).toMatchObject({
    written: 1,
  });
  expect((await readings()).map((r) => [r.count, r.rating])).toEqual([
    [121, 4.6],
    [122, 4.6],
  ]);
});
