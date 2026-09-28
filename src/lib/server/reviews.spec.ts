import { http, HttpResponse } from 'msw';
import { describe, expect, onTestFinished, vi } from 'vitest';
import { ago, HOUR } from '../../tests/support/clock';
import { testDb } from '../../tests/support/db';
import { setEnv } from '../../tests/support/env';
import { interceptRequests, PLACES_DETAILS_URL, server } from '../../tests/support/msw';
import { exhaustRateLimit } from '../../tests/support/rate-limit';
import { makeRestaurant, makeReviewReading } from '../../tests/support/seed';
import { test as base } from '../../tests/support/test';
import { reviewCountEntry } from './db/schema';
import { refreshReviewCounts } from './reviews';

// The refresh against a fake Google: which restaurants are asked about, and
// what a reading, a missing count and a failure each leave behind.

interceptRequests();

/**
 * A database test on a deployment with a Places key, which `.env.test` leaves
 * blank. Not `auto`: an auto fixture is built before setup.ts's `resetEnv`,
 * which would wipe the key again.
 */
const test = base.extend<{ places: void }>({
  places: async ({ db: _db }, use) => {
    setEnv({ GOOGLE_PLACES_API_KEY: 'test-places-key' });
    await use();
  }
});

/** Google's answer per place ID: its review figures, or an HTTP status to fail with. Records who was asked. */
function googleAnswers(
  answers: Record<string, { rating?: number; userRatingCount?: number } | number>
) {
  const asked: string[] = [];
  server.use(
    http.get(PLACES_DETAILS_URL, ({ params }) => {
      const placeId = String(params.placeId);
      asked.push(placeId);
      const answer = answers[placeId];
      return typeof answer === 'number'
        ? new HttpResponse('unavailable', { status: answer })
        : HttpResponse.json({ id: placeId, ...answer });
    })
  );
  return asked;
}

async function readings() {
  const db = await testDb();
  return db
    .select({
      restaurantId: reviewCountEntry.restaurantId,
      count: reviewCountEntry.count,
      rating: reviewCountEntry.rating,
      source: reviewCountEntry.source
    })
    .from(reviewCountEntry);
}

describe('refreshReviewCounts', () => {
  test('records a reading for a restaurant with a listing', async ({ places: _places }) => {
    const rest = await makeRestaurant({ googlePlaceId: 'place-a' });
    googleAnswers({ 'place-a': { rating: 4.6, userRatingCount: 114 } });

    expect(await refreshReviewCounts()).toEqual({
      due: 1,
      written: 1,
      missing: 0,
      errors: 0,
      skipped: false
    });
    expect(await readings()).toEqual([
      { restaurantId: rest.id, count: 114, rating: 4.6, source: 'places' }
    ]);
  });

  test('asks only about restaurants due a reading: listed, live, real and not read today', async ({
    places: _places
  }) => {
    const due = await makeRestaurant({ googlePlaceId: 'place-due' });
    await makeReviewReading(due.id, 100, ago(21 * HOUR));
    const fresh = await makeRestaurant({ googlePlaceId: 'place-fresh' });
    await makeReviewReading(fresh.id, 100, ago(2 * HOUR));
    await makeRestaurant({ googlePlaceId: 'place-paused', pausedAt: new Date() });
    await makeRestaurant({ googlePlaceId: 'place-demo', isDemo: true });
    await makeRestaurant({ googlePlaceId: null });
    const asked = googleAnswers({ 'place-due': { rating: 4.5, userRatingCount: 101 } });

    const summary = await refreshReviewCounts();

    expect(summary).toMatchObject({ due: 1, written: 1 });
    expect(asked).toEqual(['place-due']);
  });

  test('writes nothing for a listing Google answers without a count', async ({
    places: _places
  }) => {
    // A zero would read as every review deleted.
    await makeRestaurant({ googlePlaceId: 'place-gone' });
    googleAnswers({ 'place-gone': {} });

    expect(await refreshReviewCounts()).toMatchObject({ due: 1, written: 0, missing: 1 });
    expect(await readings()).toEqual([]);
  });

  test('keeps going past a restaurant whose lookup fails', async ({ places: _places }) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => error.mockRestore());
    const broken = await makeRestaurant({ googlePlaceId: 'place-broken' });
    const fine = await makeRestaurant({ googlePlaceId: 'place-fine' });
    googleAnswers({ 'place-broken': 500, 'place-fine': { rating: 4.2, userRatingCount: 40 } });

    expect(await refreshReviewCounts()).toMatchObject({ due: 2, written: 1, errors: 1 });
    expect((await readings()).map((r) => r.restaurantId)).toEqual([fine.id]);
    // Named in the log, so an operator can find which listing broke.
    expect(error).toHaveBeenCalledWith(expect.stringContaining(broken.id));
  });

  test('asks Google nothing without a Places key', async ({ places: _places }) => {
    setEnv({ GOOGLE_PLACES_API_KEY: '' });
    await makeRestaurant({ googlePlaceId: 'place-a' });
    const asked = googleAnswers({});

    expect(await refreshReviewCounts()).toMatchObject({ due: 0, skipped: true });
    expect(asked).toEqual([]);
  });

  test('stops once the day’s refresh budget is spent', async ({ places: _places }) => {
    await makeRestaurant({ googlePlaceId: 'place-a' });
    await exhaustRateLimit('places:refresh:global');
    const asked = googleAnswers({ 'place-a': { rating: 4.5, userRatingCount: 10 } });

    expect(await refreshReviewCounts()).toMatchObject({ due: 1, written: 0, skipped: true });
    expect(asked).toEqual([]);
  });
});
