import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { setEnv } from '../../tests/support/env';
import { interceptRequests, PLACES_DETAILS_URL, server } from '../../tests/support/msw';
import { exhaustRateLimit } from '../../tests/support/rate-limit';
import { makeRestaurant, makeReviewReading } from '../../tests/support/seed';
import { reviewCountEntry } from './db/schema';
import { refreshReviewCounts } from './reviews';

// The refresh against a fake Google: which restaurants are asked about, and
// what a reading, a missing count and a failure each leave behind.

interceptRequests();

const HOUR = 3_600_000;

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
  beforeEach(async () => {
    await resetDb();
    setEnv({ GOOGLE_PLACES_API_KEY: 'test-places-key' });
  });

  it('records a reading for a restaurant with a listing', async () => {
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

  it('asks only about restaurants due a reading: listed, live, real and not read today', async () => {
    const due = await makeRestaurant({ googlePlaceId: 'place-due' });
    await makeReviewReading(due.id, 100, new Date(Date.now() - 21 * HOUR));
    const fresh = await makeRestaurant({ googlePlaceId: 'place-fresh' });
    await makeReviewReading(fresh.id, 100, new Date(Date.now() - 2 * HOUR));
    await makeRestaurant({ googlePlaceId: 'place-paused', pausedAt: new Date() });
    await makeRestaurant({ googlePlaceId: 'place-demo', isDemo: true });
    await makeRestaurant({ googlePlaceId: null });
    const asked = googleAnswers({ 'place-due': { rating: 4.5, userRatingCount: 101 } });

    const summary = await refreshReviewCounts();

    expect(summary).toMatchObject({ due: 1, written: 1 });
    expect(asked).toEqual(['place-due']);
  });

  it('writes nothing for a listing Google answers without a count', async () => {
    // A zero would read as every review deleted.
    await makeRestaurant({ googlePlaceId: 'place-gone' });
    googleAnswers({ 'place-gone': {} });

    expect(await refreshReviewCounts()).toMatchObject({ due: 1, written: 0, missing: 1 });
    expect(await readings()).toEqual([]);
  });

  it('keeps going past a restaurant whose lookup fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const broken = await makeRestaurant({ googlePlaceId: 'place-broken' });
      const fine = await makeRestaurant({ googlePlaceId: 'place-fine' });
      googleAnswers({ 'place-broken': 500, 'place-fine': { rating: 4.2, userRatingCount: 40 } });

      expect(await refreshReviewCounts()).toMatchObject({ due: 2, written: 1, errors: 1 });
      expect((await readings()).map((r) => r.restaurantId)).toEqual([fine.id]);
      expect(error).toHaveBeenCalledWith(expect.stringContaining(`reviews: ${broken.id} failed`));
    } finally {
      error.mockRestore();
    }
  });

  it('asks Google nothing without a Places key', async () => {
    setEnv({ GOOGLE_PLACES_API_KEY: '' });
    await makeRestaurant({ googlePlaceId: 'place-a' });
    const asked = googleAnswers({});

    expect(await refreshReviewCounts()).toMatchObject({ due: 0, skipped: true });
    expect(asked).toEqual([]);
  });

  it('stops once the day’s refresh budget is spent', async () => {
    await makeRestaurant({ googlePlaceId: 'place-a' });
    await exhaustRateLimit('places:refresh:global');
    const asked = googleAnswers({ 'place-a': { rating: 4.5, userRatingCount: 10 } });

    expect(await refreshReviewCounts()).toMatchObject({ due: 1, written: 0, skipped: true });
    expect(asked).toEqual([]);
  });
});
