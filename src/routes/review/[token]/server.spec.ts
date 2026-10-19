import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { restaurant } from '#lib/server/db/schema.js';
import { routeEvent, settle } from '../../../tests/support/requests';
import { makeWelcomedOffer } from '../../../tests/support/seed';
import { test } from '../../../tests/support/test';
import { GET } from './+server';

// The short review link a review-request text carries, because a Google
// review URL is arbitrary length and cannot be trimmed.

async function visit(token: string) {
  const event = await routeEvent('/review/[token]', { params: { token } });
  return settle(() => GET(event as unknown as Parameters<typeof GET>[0]));
}

const offerFor = (over: Parameters<typeof makeWelcomedOffer>[1] = {}) =>
  makeWelcomedOffer({}, over);

describe('the review redirect', () => {
  test('sends the guest to their restaurant’s review page, temporarily', async ({ db: _db }) => {
    // A 302, never a 301: the review URL is an editable field.
    const { rest, off } = await offerFor();

    expect(await visit(off.token)).toEqual({
      kind: 'redirect',
      status: 302,
      location: rest.googleReviewUrl
    });
  });

  test('is a dead end for a token that means nothing', async ({ db: _db }) => {
    expect(await visit('not-a-real-token')).toMatchObject({ kind: 'error', status: 404 });
  });

  test('is a dead end once the restaurant clears its review URL', async ({ db }) => {
    const { rest, off } = await offerFor();
    await db.update(restaurant).set({ googleReviewUrl: null }).where(eq(restaurant.id, rest.id));

    expect(await visit(off.token)).toMatchObject({ kind: 'error', status: 404 });
  });

  test('resolves the right restaurant when several have offers out', async ({ db: _db }) => {
    const mine = await offerFor({ googleReviewUrl: 'https://g.page/r/mine/review' });
    await offerFor({ googleReviewUrl: 'https://g.page/r/theirs/review' });

    expect(await visit(mine.off.token)).toMatchObject({
      location: 'https://g.page/r/mine/review'
    });
  });
});
