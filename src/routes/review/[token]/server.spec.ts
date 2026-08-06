import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { makeOffer, makeWelcomedGuest } from '../../../tests/support/seed';
import { restaurant } from '$lib/server/db/schema';
import { GET } from './+server';

/**
 * The short review link a review-request text carries.
 *
 * It exists so that message can be assembled against a budget at all: a Google
 * review URL is arbitrary, routinely over ninety characters, and cannot be
 * trimmed the way an offer description can.
 */

/** Calls the handler and returns the thrown redirect or error response. */
async function visit(token: string) {
  try {
    await GET({ params: { token } } as unknown as Parameters<typeof GET>[0]);
    throw new Error('handler returned without redirecting');
  } catch (thrown) {
    return thrown as { status: number; location?: string };
  }
}

async function offerFor(over: Parameters<typeof makeWelcomedGuest>[0] = {}) {
  const { rest, welcome, cust } = await makeWelcomedGuest(over);
  const off = await makeOffer({
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: welcome.id
  });
  return { rest, off };
}

describe('the review redirect', () => {
  beforeEach(resetDb);

  it('sends the guest to their restaurant’s review page', async () => {
    const { rest, off } = await offerFor();

    const result = await visit(off.token);

    expect(result.status).toBe(302);
    expect(result.location).toBe(rest.googleReviewUrl);
  });

  it('redirects temporarily, because the review URL is an editable field', async () => {
    // A 301 would be cached in the guest's browser past an edit, and the next
    // text would silently send them to the old link.
    const { off } = await offerFor();
    expect((await visit(off.token)).status).toBe(302);
  });

  it('is a dead end for a token that means nothing', async () => {
    expect((await visit('not-a-real-token')).status).toBe(404);
  });

  it('is a dead end once the restaurant clears its review URL', async () => {
    const { rest, off } = await offerFor();
    const db = await testDb();
    await db
      .update(restaurant)
      .set({ googleReviewUrl: null })
      .where(eq(restaurant.id, rest.id));

    expect((await visit(off.token)).status).toBe(404);
  });

  it('resolves the right restaurant when several have offers out', async () => {
    // The token is the only thing scoping this, so a query that lost its join
    // would send one restaurant's guests to another's review page.
    const mine = await offerFor({ googleReviewUrl: 'https://g.page/r/mine/review' });
    await offerFor({ googleReviewUrl: 'https://g.page/r/theirs/review' });

    expect((await visit(mine.off.token)).location).toBe('https://g.page/r/mine/review');
  });
});
