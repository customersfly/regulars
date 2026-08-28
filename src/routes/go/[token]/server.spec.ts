import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { makeOffer, makeWelcomedGuest } from '../../../tests/support/seed';
import { offer, restaurant } from '$lib/server/db/schema';
import { GET } from './+server';

/**
 * The tracked offer link every guest message carries: it records the click and
 * sends the guest on to the restaurant's own ordering site.
 */

/** Calls the handler and returns the thrown redirect or error response. */
async function visit(token: string, headers: Record<string, string> = {}, method = 'GET') {
  try {
    await GET({
      params: { token },
      request: new Request('https://app.test/go/' + token, { method, headers })
    } as unknown as Parameters<typeof GET>[0]);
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

async function clickedAtOf(id: string) {
  const db = await testDb();
  const [row] = await db.select({ clickedAt: offer.clickedAt }).from(offer).where(eq(offer.id, id));
  return row.clickedAt;
}

describe('the tracked ordering link', () => {
  beforeEach(resetDb);

  it('sends the guest to their restaurant’s ordering site', async () => {
    const { rest, off } = await offerFor();

    const result = await visit(off.token);

    expect(result.status).toBe(302);
    expect(result.location).toBe(rest.orderingUrl);
  });

  it('records the click on the way through', async () => {
    const { off } = await offerFor();
    expect(off.clickedAt).toBeNull();

    await visit(off.token);

    expect(await clickedAtOf(off.id)).toBeInstanceOf(Date);
  });

  it('keeps the first click — a second visit only redirects', async () => {
    const { off } = await offerFor();

    await visit(off.token);
    const first = await clickedAtOf(off.id);
    const again = await visit(off.token);

    expect(again.status).toBe(302);
    expect(await clickedAtOf(off.id)).toEqual(first);
  });

  it('does not count a prefetch or a HEAD probe as a click', async () => {
    // Mail clients and link scanners fetch links the guest never tapped; the
    // ones that identify themselves must not gate a reminder off or trigger a
    // review request.
    const { off } = await offerFor();

    expect((await visit(off.token, { 'sec-purpose': 'prefetch;anonymous-client-ip' })).status).toBe(
      302
    );
    expect((await visit(off.token, { purpose: 'prefetch' })).status).toBe(302);
    expect((await visit(off.token, {}, 'HEAD')).status).toBe(302);

    expect(await clickedAtOf(off.id)).toBeNull();
  });

  it('redirects temporarily, because the ordering URL is an editable field', async () => {
    // A 301 would be cached in the guest's browser past an edit, and the next
    // message would silently send them to the old site.
    const { off } = await offerFor();
    expect((await visit(off.token)).status).toBe(302);
  });

  it('is a dead end for a token that means nothing', async () => {
    expect((await visit('not-a-real-token')).status).toBe(404);
  });

  it('is a dead end for a restaurant with no ordering site', async () => {
    const { off } = await offerFor({ orderingUrl: null });
    expect((await visit(off.token)).status).toBe(404);
  });

  it('still redirects for a paused restaurant', async () => {
    // Pausing suppresses sends, not links already sitting in guests' inboxes.
    const { rest, off } = await offerFor({ pausedAt: new Date() });
    expect((await visit(off.token)).location).toBe(rest.orderingUrl);
  });

  it('resolves the right restaurant when several have offers out', async () => {
    // The token is the only thing scoping this, so a query that lost its join
    // would send one restaurant's guests to another's ordering site.
    const mine = await offerFor({ orderingUrl: 'https://order.example/mine' });
    await offerFor({ orderingUrl: 'https://order.example/theirs' });

    expect((await visit(mine.off.token)).location).toBe('https://order.example/mine');
  });
});
