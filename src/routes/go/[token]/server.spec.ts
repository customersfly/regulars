import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { makeCustomer, makeOffer, makeWelcomedGuest } from '../../../tests/support/seed';
import { offer } from '$lib/server/db/schema';
import { actions, load } from './+page.server';

/**
 * The tracked offer link every guest message carries.
 *
 * For an online-only restaurant it is the redirect it always was: the load
 * records the click and sends the guest on to the ordering site. For a
 * restaurant with an in-store door it is a page with a door per mode, and the
 * doors are POSTs. Both halves are pinned here, and the first half is pinned
 * against exactly the behaviour the old GET handler had.
 */

type Thrown = { status: number; location?: string };

function eventFor(token: string, headers: Record<string, string> = {}, method = 'GET') {
  return {
    params: { token },
    request: new Request('https://app.test/go/' + token, { method, headers }),
    getClientAddress: () => '203.0.113.9'
  };
}

/** Runs the load and returns the thrown redirect or error response. */
async function visit(token: string, headers: Record<string, string> = {}, method = 'GET') {
  try {
    await load(eventFor(token, headers, method) as unknown as Parameters<typeof load>[0]);
    throw new Error('load returned without redirecting');
  } catch (thrown) {
    return thrown as Thrown;
  }
}

/** Runs the load expecting page data. */
const runLoad = (token: string, headers: Record<string, string> = {}, method = 'GET') =>
  load(eventFor(token, headers, method) as unknown as Parameters<typeof load>[0]) as Promise<
    Exclude<Awaited<ReturnType<typeof load>>, void>
  >;

async function online(token: string) {
  try {
    await actions.online(eventFor(token) as unknown as Parameters<(typeof actions)['online']>[0]);
    throw new Error('action returned without redirecting');
  } catch (thrown) {
    return thrown as Thrown;
  }
}

const redeem = (token: string, ip = '203.0.113.9') =>
  actions.redeem({
    ...eventFor(token),
    getClientAddress: () => ip
  } as unknown as Parameters<(typeof actions)['redeem']>[0]);

async function offerFor(over: Parameters<typeof makeWelcomedGuest>[0] = {}) {
  const { rest, welcome, cust } = await makeWelcomedGuest(over);
  const off = await makeOffer({
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: welcome.id
  });
  return { rest, off };
}

async function stampsOf(id: string) {
  const db = await testDb();
  const [row] = await db
    .select({ clickedAt: offer.clickedAt, redeemedAt: offer.redeemedAt })
    .from(offer)
    .where(eq(offer.id, id));
  return row;
}

describe('an online-only restaurant’s link', () => {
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

    expect((await stampsOf(off.id)).clickedAt).toBeInstanceOf(Date);
  });

  it('keeps the first click — a second visit only redirects', async () => {
    const { off } = await offerFor();

    await visit(off.token);
    const first = (await stampsOf(off.id)).clickedAt;
    const again = await visit(off.token);

    expect(again.status).toBe(302);
    expect((await stampsOf(off.id)).clickedAt).toEqual(first);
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

    expect((await stampsOf(off.id)).clickedAt).toBeNull();
  });

  it('redirects temporarily, because the ordering URL is an editable field', async () => {
    // A 301 would be cached in the guest's browser past an edit, and the next
    // message would silently send them to the old site.
    const { off } = await offerFor();
    expect((await visit(off.token)).status).toBe(302);
  });

  it('lands on the offer’s own link when it has one, the restaurant’s page otherwise', async () => {
    // The destination is the offer's: a template that deep-links to its item
    // sends its guests there, and every other offer of the same restaurant
    // still goes to the ordering page. Snapshotted on the offer, so the
    // template can be edited later without moving a link already sent.
    const { rest, welcome, cust } = await makeWelcomedGuest();
    const own = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { orderingUrl: 'https://order.example/items/tiramisu' }
    );

    expect((await visit(own.token)).location).toBe('https://order.example/items/tiramisu');

    const other = await makeCustomer(rest.id);
    const plain = await makeOffer({
      restaurantId: rest.id,
      customerId: other.id,
      campaignId: welcome.id
    });
    expect((await visit(plain.token)).location).toBe(rest.orderingUrl);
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

  it('has no in-store door: a crafted redeem is a dead end', async () => {
    const { off } = await offerFor();
    await expect(redeem(off.token)).rejects.toMatchObject({ status: 404 });
    expect((await stampsOf(off.id)).redeemedAt).toBeNull();
  });
});

describe('a restaurant with an in-store door', () => {
  beforeEach(resetDb);

  it('opens a page with both doors for `both`, and stamps nothing on the way in', async () => {
    const { rest, off } = await offerFor({ redemption: 'both' });

    const data = await runLoad(off.token);

    expect(data).toMatchObject({
      restaurantName: rest.name,
      description: off.description,
      canOrderOnline: true,
      redeemedAt: null,
      redeemedAgoMs: null
    });
    // The page carries no bearer-adjacent data: no token, no guest.
    expect(JSON.stringify(data)).not.toContain(off.token);
    expect((await stampsOf(off.id)).clickedAt).toBeNull();
    // Nor on a HEAD, which is the same page.
    await runLoad(off.token, {}, 'HEAD');
    expect((await stampsOf(off.id)).clickedAt).toBeNull();
  });

  it('opens the in-store door alone for a counter restaurant', async () => {
    const { off } = await offerFor({ redemption: 'in-store', orderingUrl: null });
    expect((await runLoad(off.token)).canOrderOnline).toBe(false);
  });

  it('offers one door when a `both` restaurant has no ordering site yet', async () => {
    // The setup gap flags it; a guest holding a working gift gets the door
    // that works rather than a dead link.
    const { off } = await offerFor({ redemption: 'both', orderingUrl: null });
    expect((await runLoad(off.token)).canOrderOnline).toBe(false);
    await expect(online(off.token)).resolves.toMatchObject({ status: 404 });
  });

  it('still opens for a paused restaurant', async () => {
    const { off } = await offerFor({ redemption: 'both', pausedAt: new Date() });
    expect((await runLoad(off.token)).canOrderOnline).toBe(true);
  });

  describe('the online door', () => {
    it('stamps the click and redirects, first click wins', async () => {
      const { rest, off } = await offerFor({ redemption: 'both' });

      const first = await online(off.token);
      expect(first).toMatchObject({ status: 302, location: rest.orderingUrl });
      const stamped = (await stampsOf(off.id)).clickedAt;
      expect(stamped).toBeInstanceOf(Date);

      const again = await online(off.token);
      expect(again.status).toBe(302);
      expect((await stampsOf(off.id)).clickedAt).toEqual(stamped);
    });

    it('lands on the offer’s own link too', async () => {
      const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' });
      const own = await makeOffer(
        { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
        { orderingUrl: 'https://order.example/items/tiramisu' }
      );
      expect((await online(own.token)).location).toBe('https://order.example/items/tiramisu');
      // An offer with its own link has a door even before the restaurant's
      // page is filled in.
      const {
        rest: bare,
        welcome: w2,
        cust: c2
      } = await makeWelcomedGuest({
        redemption: 'both',
        orderingUrl: null
      });
      const linked = await makeOffer(
        { restaurantId: bare.id, customerId: c2.id, campaignId: w2.id },
        { orderingUrl: 'https://order.example/items/tiramisu' }
      );
      expect((await runLoad(linked.token)).canOrderOnline).toBe(true);
    });

    it('is a dead end for a counter restaurant', async () => {
      const { off } = await offerFor({ redemption: 'in-store' });
      expect((await online(off.token)).status).toBe(404);
      expect((await stampsOf(off.id)).clickedAt).toBeNull();
    });

    it('is a dead end for a token that means nothing', async () => {
      expect((await online('not-a-real-token')).status).toBe(404);
    });
  });

  describe('the in-store door', () => {
    it('stamps the redemption once and hands back its age', async () => {
      const { off } = await offerFor({ redemption: 'both' });

      const result = await redeem(off.token);

      expect(result).toMatchObject({ redeemed: true });
      const age = (result as { redeemedAgoMs: number }).redeemedAgoMs;
      expect(age).toBeGreaterThanOrEqual(0);
      expect(age).toBeLessThan(5_000);
      expect((await stampsOf(off.id)).redeemedAt).toBeInstanceOf(Date);
      // Redeeming is not clicking: the online door's stamp stays untouched.
      expect((await stampsOf(off.id)).clickedAt).toBeNull();
    });

    it('refuses a second tap and leaves the first stamp standing', async () => {
      const { off } = await offerFor({ redemption: 'in-store' });
      await redeem(off.token);
      const first = (await stampsOf(off.id)).redeemedAt;

      const again = (await redeem(off.token)) as { status: number; data: { message: string } };

      expect(again.status).toBe(409);
      expect(again.data.message).toMatch(/already been redeemed/);
      expect((await stampsOf(off.id)).redeemedAt).toEqual(first);
    });

    it('carries a recent redemption back through the load, as an age', async () => {
      // A reload at the counter keeps the countdown: the load says how old
      // the redemption is, and the page decides from that alone.
      const { off } = await offerFor({ redemption: 'both' });
      await redeem(off.token);

      const data = await runLoad(off.token);

      expect(data.redeemedAt).toBeTypeOf('string');
      expect(data.redeemedAgoMs).toBeGreaterThanOrEqual(0);
      expect(data.redeemedAgoMs).toBeLessThan(5_000);
    });

    it('reports an old redemption as old', async () => {
      const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' });
      const off = await makeOffer(
        { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
        { redeemedAt: new Date(Date.now() - 3 * 3_600_000) }
      );

      const data = await runLoad(off.token);

      expect(data.redeemedAgoMs).toBeGreaterThan(2 * 3_600_000);
    });

    it('is a dead end for a token that means nothing, and counts the miss per IP', async () => {
      // Sixty misses an hour per address, then a 429 — and the valid path
      // draws on a different budget, so a flood of junk cannot disable the
      // door for every guest on the venue's Wi-Fi.
      for (let i = 0; i < 60; i++) {
        await expect(redeem('junk-' + i, '198.51.100.7')).rejects.toMatchObject({ status: 404 });
      }
      const refused = (await redeem('junk-61', '198.51.100.7')) as { status: number };
      expect(refused.status).toBe(429);

      const { off } = await offerFor({ redemption: 'both' });
      expect(await redeem(off.token, '198.51.100.7')).toMatchObject({ redeemed: true });
    });

    it('bounds one offer’s taps, and a refused tap touches nothing', async () => {
      const { off } = await offerFor({ redemption: 'both' });
      // The first tap redeems; nine more are 409s against the same budget.
      await redeem(off.token);
      for (let i = 0; i < 9; i++) {
        expect((await redeem(off.token)) as { status: number }).toMatchObject({ status: 409 });
      }
      const eleventh = (await redeem(off.token)) as { status: number };
      expect(eleventh.status).toBe(429);
    });
  });
});
