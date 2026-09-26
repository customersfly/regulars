import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { eq } from 'drizzle-orm';
import { resetDb, testDb } from '../../tests/support/db';
import { setEnv } from '../../tests/support/env';
import { makeRestaurant } from '../../tests/support/seed';
import { rateLimit, reviewCountEntry } from './db/schema';
import { refreshReviewCounts } from './reviews';

/**
 * The scheduled Google review refresh. Places is reached through the global
 * `fetch`, stubbed per test and restored after it: a spy on a global, not a
 * module mock, so the shared registry is untouched.
 */

/** What Places answers for each place ID; an Error makes that call fail. */
type Answers = Record<string, { rating?: number; userRatingCount?: number } | Error>;

let fetchSpy: MockInstance<typeof fetch> | undefined;

function placesAnswering(answers: Answers) {
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const placeId = decodeURIComponent(String(input).split('/').at(-1) ?? '');
    const answer = answers[placeId];
    if (answer instanceof Error) return new Response(answer.message, { status: 500 });
    return Response.json({ id: placeId, ...answer });
  });
  return fetchSpy;
}

async function readingsFor(restaurantId: string) {
  const db = await testDb();
  return db
    .select({ count: reviewCountEntry.count, rating: reviewCountEntry.rating })
    .from(reviewCountEntry)
    .where(eq(reviewCountEntry.restaurantId, restaurantId));
}

describe('refreshReviewCounts', () => {
  beforeEach(async () => {
    await resetDb();
    setEnv({ GOOGLE_PLACES_API_KEY: 'test-key' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    fetchSpy?.mockRestore();
    fetchSpy = undefined;
    vi.mocked(console.error).mockRestore();
  });

  it('skips the run, calling nobody, when no Places key is configured', async () => {
    setEnv({ GOOGLE_PLACES_API_KEY: '' });
    const places = placesAnswering({});
    await makeRestaurant({ googlePlaceId: 'place-a' });

    expect(await refreshReviewCounts()).toMatchObject({ skipped: true, due: 0, written: 0 });
    expect(places).not.toHaveBeenCalled();
  });

  it('takes one reading per due restaurant, and only the due ones', async () => {
    const places = placesAnswering({ 'place-a': { rating: 4.6, userRatingCount: 120 } });
    const due = await makeRestaurant({ googlePlaceId: 'place-a' });
    // Each of these is never due: no listing, paused, the demo, or read recently.
    await makeRestaurant({ googlePlaceId: null });
    await makeRestaurant({ googlePlaceId: 'place-paused', pausedAt: new Date() });
    await makeRestaurant({ googlePlaceId: 'place-demo', isDemo: true });
    const fresh = await makeRestaurant({ googlePlaceId: 'place-fresh' });
    const db = await testDb();
    await db
      .insert(reviewCountEntry)
      .values({ restaurantId: fresh.id, count: 10, rating: 4, source: 'places' });

    expect(await refreshReviewCounts()).toEqual({
      due: 1,
      written: 1,
      missing: 0,
      errors: 0,
      skipped: false
    });
    expect(places).toHaveBeenCalledOnce();
    expect(await readingsFor(due.id)).toEqual([{ count: 120, rating: 4.6 }]);
  });

  it('writes nothing, not a zero, when Google answers without a count', async () => {
    placesAnswering({ 'place-a': { rating: 4.2 } });
    const rest = await makeRestaurant({ googlePlaceId: 'place-a' });

    expect(await refreshReviewCounts()).toMatchObject({ due: 1, written: 0, missing: 1 });
    expect(await readingsFor(rest.id)).toEqual([]);
  });

  it('keeps going past one restaurant whose lookup fails', async () => {
    placesAnswering({
      'place-bad': new Error('NOT_FOUND'),
      'place-good': { rating: 4.8, userRatingCount: 55 }
    });
    const bad = await makeRestaurant({ googlePlaceId: 'place-bad' });
    const good = await makeRestaurant({ googlePlaceId: 'place-good' });

    expect(await refreshReviewCounts()).toMatchObject({ due: 2, written: 1, errors: 1 });
    expect(await readingsFor(bad.id)).toEqual([]);
    expect(await readingsFor(good.id)).toEqual([{ count: 55, rating: 4.8 }]);
  });

  it('stops, calling nobody, once the daily budget is spent', async () => {
    const places = placesAnswering({ 'place-a': { userRatingCount: 1 } });
    await makeRestaurant({ googlePlaceId: 'place-a' });
    const db = await testDb();
    await db
      .insert(rateLimit)
      .values({ key: 'places:refresh:global', windowStart: new Date(), count: 1000 });

    expect(await refreshReviewCounts()).toMatchObject({ due: 1, written: 0, skipped: true });
    expect(places).not.toHaveBeenCalled();
  });
});
