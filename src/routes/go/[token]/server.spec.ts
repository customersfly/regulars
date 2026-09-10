import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { makeCustomer, makeOffer, makeWelcomedGuest } from '../../../tests/support/seed';
import { offer, offerItem } from '$lib/server/db/schema';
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

/** One gift as the page payload carries it — see the load. */
type Gift = {
  id: string;
  description: string;
  promoCode: string | null;
  canOrderOnline: boolean;
  redeemedAt: string | null;
  redeemedAgoMs: number | null;
};

/**
 * `item` is the gift the doors post back — an offer carries one per welcome
 * offer, and the URL's token names the offer while the body names the gift.
 */
function eventFor(
  token: string,
  headers: Record<string, string> = {},
  method = 'GET',
  item?: string
) {
  const body = new FormData();
  if (item !== undefined) body.set('item', item);
  return {
    params: { token },
    request: new Request('https://app.test/go/' + token, {
      method,
      headers,
      ...(item === undefined ? {} : { body })
    }),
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

async function online(token: string, item = '') {
  try {
    await actions.online(
      eventFor(token, {}, 'POST', item) as unknown as Parameters<(typeof actions)['online']>[0]
    );
    throw new Error('action returned without redirecting');
  } catch (thrown) {
    return thrown as Thrown;
  }
}

const redeem = (token: string, item = '', ip = '203.0.113.9') =>
  actions.redeem({
    ...eventFor(token, {}, 'POST', item),
    getClientAddress: () => ip
  } as unknown as Parameters<(typeof actions)['redeem']>[0]);

async function offerFor(
  over: Parameters<typeof makeWelcomedGuest>[0] = {},
  offers: Parameters<typeof makeWelcomedGuest>[3] = [{}]
) {
  const { rest, welcome, cust } = await makeWelcomedGuest(over, {}, {}, offers);
  const off = await makeOffer({
    restaurantId: rest.id,
    customerId: cust.id,
    campaignId: welcome.id
  });
  return { rest, off, gift: off.items[0].id };
}

async function giftStampsOf(id: string) {
  const db = await testDb();
  const [row] = await db
    .select({ clickedAt: offerItem.clickedAt, redeemedAt: offerItem.redeemedAt })
    .from(offerItem)
    .where(eq(offerItem.id, id));
  return row;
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

  it('is a dead end with several gifts and nowhere to send them either', async () => {
    // The same answer as the single-gift case, rather than a page of tickets
    // with no working button on any of them.
    const { off } = await offerFor({ orderingUrl: null }, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    expect((await visit(off.token)).status).toBe(404);
  });

  it('opens the page when one gift of a set has a link of its own', async () => {
    const { off } = await offerFor({ orderingUrl: null }, [
      { description: 'A free starter' },
      { description: 'A free dessert', orderingUrl: 'https://order.example/items/dessert' }
    ]);

    const data = await runLoad(off.token);

    expect(data.items.map((gift: Gift) => gift.canOrderOnline)).toEqual([false, true]);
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
    const { off, gift } = await offerFor();
    await expect(redeem(off.token, gift)).rejects.toMatchObject({ status: 404 });
    expect((await stampsOf(off.id)).redeemedAt).toBeNull();
  });

  it('renders the page instead when the guest holds more than one gift', async () => {
    // One link cannot 302 to several destinations, and redirecting to the
    // first would hide the rest behind a jump the guest never sees. So a set
    // gets the page — with the online doors alone, since there is no counter.
    const { off } = await offerFor({}, [
      { description: 'A free starter' },
      { description: 'A free dessert', orderingUrl: 'https://order.example/items/dessert' }
    ]);

    const data = await runLoad(off.token);

    expect(data.canRedeemInStore).toBe(false);
    expect(data.items).toHaveLength(2);
    expect(data.items.every((gift: Gift) => gift.canOrderOnline)).toBe(true);
    // Nothing is stamped by opening it, exactly as the page never is.
    expect((await stampsOf(off.id)).clickedAt).toBeNull();
  });

  it('opens each of a set’s doors on its own destination', async () => {
    const { rest, off } = await offerFor({}, [
      { description: 'A free starter' },
      { description: 'A free dessert', orderingUrl: 'https://order.example/items/dessert' }
    ]);
    const [starter, dessert] = off.items;

    expect((await online(off.token, dessert.id)).location).toBe(
      'https://order.example/items/dessert'
    );
    // The one with no link of its own falls back to the restaurant's page.
    expect((await online(off.token, starter.id)).location).toBe(rest.orderingUrl);
  });
});

describe('a restaurant with an in-store door', () => {
  beforeEach(resetDb);

  it('opens a page with both doors for `both`, and stamps nothing on the way in', async () => {
    const { rest, off } = await offerFor({ redemption: 'both' });

    const data = await runLoad(off.token);

    expect(data).toMatchObject({
      restaurantName: rest.name,
      canRedeemInStore: true,
      items: [
        {
          description: off.items[0].description,
          canOrderOnline: true,
          redeemedAt: null,
          redeemedAgoMs: null
        }
      ]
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
    const data = await runLoad(off.token);
    expect(data.canRedeemInStore).toBe(true);
    expect(data.items[0].canOrderOnline).toBe(false);
  });

  it('offers one door when a `both` restaurant has no ordering site yet', async () => {
    // The setup gap flags it; a guest holding a working gift gets the door
    // that works rather than a dead link.
    const { off, gift } = await offerFor({ redemption: 'both', orderingUrl: null });
    expect((await runLoad(off.token)).items[0].canOrderOnline).toBe(false);
    await expect(online(off.token, gift)).resolves.toMatchObject({ status: 404 });
  });

  it('still opens for a paused restaurant', async () => {
    const { off } = await offerFor({ redemption: 'both', pausedAt: new Date() });
    expect((await runLoad(off.token)).items[0].canOrderOnline).toBe(true);
  });

  it('draws a ticket per gift, in the order they were issued', async () => {
    const { off } = await offerFor({ redemption: 'both' }, [
      { description: 'A free starter', promoCode: 'STARTER' },
      { description: 'A free dessert', promoCode: 'DESSERT' }
    ]);

    const data = await runLoad(off.token);

    expect(data.items.map((gift: Gift) => gift.description)).toEqual([
      'A free starter',
      'A free dessert'
    ]);
    expect(data.items.map((gift: Gift) => gift.promoCode)).toEqual(['STARTER', 'DESSERT']);
    // Still no bearer-adjacent data, however many gifts there are.
    expect(JSON.stringify(data)).not.toContain(off.token);
  });

  describe('the online door', () => {
    it('stamps the click and redirects, first click wins', async () => {
      const { rest, off, gift } = await offerFor({ redemption: 'both' });

      const first = await online(off.token, gift);
      expect(first).toMatchObject({ status: 302, location: rest.orderingUrl });
      const stamped = (await stampsOf(off.id)).clickedAt;
      expect(stamped).toBeInstanceOf(Date);

      const again = await online(off.token, gift);
      expect(again.status).toBe(302);
      expect((await stampsOf(off.id)).clickedAt).toEqual(stamped);
    });

    it('stamps the gift that was tapped, and the offer once', async () => {
      // The offer's stamp is the roll-up every counter reads, so it carries
      // the first click; each gift carries its own.
      const { off } = await offerFor({ redemption: 'both' }, [
        { description: 'A free starter' },
        { description: 'A free dessert' }
      ]);
      const [starter, dessert] = off.items;

      await online(off.token, dessert.id);
      const rolled = (await stampsOf(off.id)).clickedAt;
      expect(rolled).toBeInstanceOf(Date);
      expect((await giftStampsOf(dessert.id)).clickedAt).toBeInstanceOf(Date);
      expect((await giftStampsOf(starter.id)).clickedAt).toBeNull();

      await online(off.token, starter.id);
      expect((await giftStampsOf(starter.id)).clickedAt).toBeInstanceOf(Date);
      expect((await stampsOf(off.id)).clickedAt).toEqual(rolled);
    });

    it('is a dead end for a gift that belongs to another offer', async () => {
      // The token is the credential; the posted id is looked up inside the
      // offer it resolved to, so someone else's gift matches nothing.
      const mine = await offerFor({ redemption: 'both' });
      const theirs = await offerFor({ redemption: 'both' });

      expect((await online(mine.off.token, theirs.gift)).status).toBe(404);
      expect((await stampsOf(theirs.off.id)).clickedAt).toBeNull();
      expect((await stampsOf(mine.off.id)).clickedAt).toBeNull();
    });

    it('lands on the offer’s own link too', async () => {
      const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' });
      const own = await makeOffer(
        { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
        { orderingUrl: 'https://order.example/items/tiramisu' }
      );
      expect((await online(own.token, own.items[0].id)).location).toBe(
        'https://order.example/items/tiramisu'
      );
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
      expect((await runLoad(linked.token)).items[0].canOrderOnline).toBe(true);
    });

    it('is a dead end for a counter restaurant', async () => {
      const { off, gift } = await offerFor({ redemption: 'in-store' });
      expect((await online(off.token, gift)).status).toBe(404);
      expect((await stampsOf(off.id)).clickedAt).toBeNull();
    });

    it('is a dead end for a token that means nothing', async () => {
      expect((await online('not-a-real-token')).status).toBe(404);
    });
  });

  describe('the in-store door', () => {
    it('stamps the redemption once and hands back its age', async () => {
      const { off, gift } = await offerFor({ redemption: 'both' });

      const result = await redeem(off.token, gift);

      expect(result).toMatchObject({ redeemed: true, item: gift });
      const age = (result as { redeemedAgoMs: number }).redeemedAgoMs;
      expect(age).toBeGreaterThanOrEqual(0);
      expect(age).toBeLessThan(5_000);
      expect((await stampsOf(off.id)).redeemedAt).toBeInstanceOf(Date);
      // Redeeming is not clicking: the online door's stamp stays untouched.
      expect((await stampsOf(off.id)).clickedAt).toBeNull();
    });

    it('refuses a second tap and leaves the first stamp standing', async () => {
      const { off, gift } = await offerFor({ redemption: 'in-store' });
      await redeem(off.token, gift);
      const first = (await stampsOf(off.id)).redeemedAt;

      const again = (await redeem(off.token, gift)) as {
        status: number;
        data: { message: string; item: string };
      };

      expect(again.status).toBe(409);
      expect(again.data.message).toMatch(/already been redeemed/);
      // The refusal names the gift, so the page raises it on that ticket
      // rather than over all of them.
      expect(again.data.item).toBe(gift);
      expect((await stampsOf(off.id)).redeemedAt).toEqual(first);
    });

    it('spends one gift of a set and leaves the rest redeemable', async () => {
      const { off } = await offerFor({ redemption: 'both' }, [
        { description: 'A free starter' },
        { description: 'A free dessert' }
      ]);
      const [starter, dessert] = off.items;

      expect(await redeem(off.token, starter.id)).toMatchObject({ redeemed: true });
      expect((await redeem(off.token, starter.id)) as { status: number }).toMatchObject({
        status: 409
      });
      expect(await redeem(off.token, dessert.id)).toMatchObject({ redeemed: true });
    });

    it('is a dead end for a gift that belongs to another offer', async () => {
      const mine = await offerFor({ redemption: 'both' });
      const theirs = await offerFor({ redemption: 'both' });

      await expect(redeem(mine.off.token, theirs.gift)).rejects.toMatchObject({ status: 404 });
      expect((await stampsOf(theirs.off.id)).redeemedAt).toBeNull();
    });

    it('carries a recent redemption back through the load, as an age', async () => {
      // A reload at the counter keeps the countdown: the load says how old
      // the redemption is, and the page decides from that alone.
      const { off, gift } = await offerFor({ redemption: 'both' });
      await redeem(off.token, gift);

      const data = await runLoad(off.token);

      expect(data.items[0].redeemedAt).toBeTypeOf('string');
      expect(data.items[0].redeemedAgoMs).toBeGreaterThanOrEqual(0);
      expect(data.items[0].redeemedAgoMs!).toBeLessThan(5_000);
    });

    it('reports an old redemption as old', async () => {
      const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' });
      const off = await makeOffer(
        { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
        { redeemedAt: new Date(Date.now() - 3 * 3_600_000) }
      );

      const data = await runLoad(off.token);

      expect(data.items[0].redeemedAgoMs!).toBeGreaterThan(2 * 3_600_000);
    });

    it('is a dead end for a token that means nothing, and counts the miss per IP', async () => {
      // Sixty misses an hour per address, then a 429 — and the valid path
      // draws on a different budget, so a flood of junk cannot disable the
      // door for every guest on the venue's Wi-Fi.
      for (let i = 0; i < 60; i++) {
        await expect(redeem('junk-' + i, '', '198.51.100.7')).rejects.toMatchObject({
          status: 404
        });
      }
      const refused = (await redeem('junk-61', '', '198.51.100.7')) as { status: number };
      expect(refused.status).toBe(429);

      const { off, gift } = await offerFor({ redemption: 'both' });
      expect(await redeem(off.token, gift, '198.51.100.7')).toMatchObject({ redeemed: true });
    });

    it('bounds one offer’s taps, and a refused tap touches nothing', async () => {
      const { off, gift } = await offerFor({ redemption: 'both' });
      // The first tap redeems; nine more are 409s against the same budget.
      await redeem(off.token, gift);
      for (let i = 0; i < 9; i++) {
        expect((await redeem(off.token, gift)) as { status: number }).toMatchObject({ status: 409 });
      }
      const eleventh = (await redeem(off.token, gift)) as { status: number };
      expect(eleventh.status).toBe(429);
    });
  });
});
