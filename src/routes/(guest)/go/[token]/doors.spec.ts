import { readFileSync } from 'node:fs';
import { describe, expect, onTestFinished, vi } from 'vitest';
import type { OfferView } from '#lib/server/offer-doors.js';
import { rewardRunKey } from '#lib/server/referral-rewards.js';
import { stampsOf } from '../../../../tests/support/db';
import { HOUR, ORIGIN } from '../../../../tests/support/clock';
import { routeEvent, settle } from '../../../../tests/support/requests';
import {
  makeCustomer,
  makeOffer,
  makePartner,
  makeReferral,
  makeRestaurant,
  makeRun,
  makeWelcome,
  makeWelcomedOffer
} from '../../../../tests/support/seed';
import { test } from '../../../../tests/support/test';
import { actions, load } from './+page.server';

// The tracked offer link and its doors (`offer-doors.ts`): a redirect for an
// online-only restaurant with one answer, a page with POST doors otherwise. A
// GET never stamps, since scanners fetch links; each door writes the pick with
// its stamp in one conditional update. See docs/decisions.md, "In-store
// redemption is the guest's own tap", "The call door dials from inside its tap"
// and "A welcome offers several gifts".

type LoadEvent = Parameters<typeof load>[0];
type ActionEvent = Parameters<(typeof actions)['online']>[0];

/** Opening the link, as a browser (or a scanner, by its headers or a HEAD) would. */
async function open(
  token: string,
  request: { method?: string; headers?: Record<string, string> } = {}
) {
  const event = await routeEvent('/go/[token]', { params: { token }, ...request });
  return settle(() => load(event as unknown as LoadEvent));
}

/** The page payload, for a link that opens a page rather than redirecting. */
async function page(token: string, method?: string) {
  const opened = await open(token, { method });
  if (opened.kind !== 'data') throw new Error(`expected the page, got ${opened.kind}`);
  return opened.data as OfferView;
}

/** A door's POST: the token names the offer, the body names the gift. */
async function tap(door: 'online' | 'call' | 'redeem', token: string, item = '', ip?: string) {
  const event = await routeEvent('/go/[token]', { params: { token }, fields: { item }, ip });
  return settle(() => actions[door](event as unknown as ActionEvent));
}

const online = (token: string, item?: string) => tap('online', token, item);
const call = (token: string, item?: string) => tap('call', token, item);
const redeem = (token: string, item?: string, ip?: string) => tap('redeem', token, item, ip);

/** A guest's welcome offer at a restaurant set up by `rest`, with a gift per entry of `gifts`. */
async function offerFor(
  rest: Parameters<typeof makeWelcomedOffer>[1] = {},
  gifts: Parameters<typeof makeWelcomedOffer>[4] = [{}]
) {
  const scene = await makeWelcomedOffer({}, rest, {}, {}, gifts);
  return { ...scene, gift: scene.off.items[0].id };
}

const TWO = [
  { description: 'A free starter', promoCode: 'STARTER' },
  {
    description: 'A free dessert',
    promoCode: 'DESSERT',
    orderingUrl: 'https://order.example/dessert'
  }
];

const UNSTAMPED = { clickedAt: null, calledAt: null, redeemedAt: null, chosenItemId: null };

const PHONE = '+16175550142';

describe('an unknown token', () => {
  test('is a dead end at every door', async ({ db: _db }) => {
    expect(await open('not-a-real-token')).toMatchObject({ kind: 'error', status: 404 });
    expect(await online('not-a-real-token')).toMatchObject({ kind: 'error', status: 404 });
    expect(await redeem('not-a-real-token')).toMatchObject({ kind: 'error', status: 404 });
  });
});

describe('an online-only restaurant’s link', () => {
  test('redirects to the ordering site, stamping the first click and the only gift', async ({
    db: _db
  }) => {
    // A 302, never a 301: the ordering URL is an editable field.
    const { rest, off, gift } = await offerFor();

    expect(await open(off.token)).toMatchObject({
      kind: 'redirect',
      status: 302,
      location: rest.orderingUrl
    });
    const first = await stampsOf(off.id);
    expect(first).toMatchObject({ clickedAt: expect.any(Date), chosenItemId: gift });

    expect(await open(off.token)).toMatchObject({ kind: 'redirect', status: 302 });
    expect(await stampsOf(off.id)).toEqual(first);
  });

  test('redirects a prefetch or a HEAD probe without stamping anything', async ({ db: _db }) => {
    // Mail scanners fetch links the guest never tapped.
    const { off } = await offerFor();

    const probes: { method?: string; headers?: Record<string, string> }[] = [
      { headers: { 'sec-purpose': 'prefetch;anonymous-client-ip' } },
      { headers: { purpose: 'prefetch' } },
      { method: 'HEAD' }
    ];
    for (const request of probes) {
      expect(await open(off.token, request), JSON.stringify(request)).toMatchObject({
        kind: 'redirect',
        status: 302
      });
    }
    expect(await stampsOf(off.id)).toEqual(UNSTAMPED);
  });

  test('lands on the gift’s own link when it has one, the restaurant’s page otherwise', async ({
    db: _db
  }) => {
    const {
      rest,
      welcome,
      off: own
    } = await makeWelcomedOffer({
      orderingUrl: 'https://order.example/items/tiramisu'
    });
    const plain = await makeOffer({
      restaurantId: rest.id,
      customerId: (await makeCustomer(rest.id)).id,
      campaignId: welcome.id
    });

    expect(await open(own.token)).toMatchObject({
      location: 'https://order.example/items/tiramisu'
    });
    expect(await open(plain.token)).toMatchObject({ location: rest.orderingUrl });
  });

  test('resolves the right restaurant when several have offers out', async ({ db: _db }) => {
    // A query that lost its join would send guests to another restaurant's site.
    const mine = await offerFor({ orderingUrl: 'https://order.example/mine' });
    await offerFor({ orderingUrl: 'https://order.example/theirs' });

    expect(await open(mine.off.token)).toMatchObject({ location: 'https://order.example/mine' });
  });

  test('is a dead end with nowhere to send one gift or several', async ({ db: _db }) => {
    const one = await offerFor({ orderingUrl: null });
    const several = await offerFor({ orderingUrl: null }, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);

    expect(await open(one.off.token)).toMatchObject({ kind: 'error', status: 404 });
    expect(await open(several.off.token)).toMatchObject({ kind: 'error', status: 404 });
  });

  test('has no in-store door: a crafted redeem is a dead end', async ({ db: _db }) => {
    const { off, gift } = await offerFor();

    expect(await redeem(off.token, gift)).toMatchObject({ kind: 'error', status: 404 });
    expect((await stampsOf(off.id)).redeemedAt).toBeNull();
  });

  describe('with a gift to pick', () => {
    test('renders the page instead of choosing for the guest, and stamps nothing', async ({
      db: _db
    }) => {
      const { off } = await offerFor({}, TWO);

      const data = await page(off.token);

      expect(data).toMatchObject({ canRedeemInStore: false, optionCount: 2 });
      expect(data.items.map((gift) => gift.canOrderOnline)).toEqual([true, true]);
      expect(await stampsOf(off.id)).toEqual(UNSTAMPED);
    });

    test('draws only the doors that work when one gift has a link of its own', async ({
      db: _db
    }) => {
      const { off } = await offerFor({ orderingUrl: null }, [
        { description: 'A free starter' },
        { description: 'A free dessert', orderingUrl: 'https://order.example/items/dessert' }
      ]);

      const data = await page(off.token);

      expect(data.items.map((gift) => gift.canOrderOnline)).toEqual([false, true]);
    });

    test('picks the gift whose door was tapped and lands on its link, else the restaurant’s', async ({
      db: _db
    }) => {
      const { rest, off } = await offerFor({}, TWO);
      const [starter, dessert] = off.items;

      expect(await online(off.token, dessert.id)).toMatchObject({
        kind: 'redirect',
        status: 302,
        location: 'https://order.example/dessert'
      });
      expect((await stampsOf(off.id)).chosenItemId).toBe(dessert.id);

      const other = await makeOffer({
        restaurantId: rest.id,
        customerId: (await makeCustomer(rest.id)).id,
        campaignId: off.campaignId
      });
      expect(await online(other.token, other.items[0].id)).toMatchObject({
        location: rest.orderingUrl
      });
      expect(other.items[0].id).not.toBe(starter.id);
    });

    test('goes straight to the pick once there is one', async ({ db: _db }) => {
      const { off } = await offerFor({}, TWO);
      await online(off.token, off.items[1].id);

      expect(await open(off.token)).toMatchObject({
        kind: 'redirect',
        location: 'https://order.example/dessert'
      });
    });

    test('refuses the other gift after the pick, and changes nothing', async ({ db: _db }) => {
      const { off } = await offerFor({}, TWO);
      const [starter, dessert] = off.items;
      await online(off.token, dessert.id);
      const before = await stampsOf(off.id);

      expect(await online(off.token, starter.id)).toMatchObject({
        kind: 'fail',
        status: 409,
        data: { item: starter.id, refused: 'chosen' }
      });
      expect(await stampsOf(off.id)).toEqual(before);
    });
  });
});

describe('a restaurant with an in-store door', () => {
  test('opens a page with both doors, stamping nothing on a GET or a HEAD', async ({ db: _db }) => {
    const { rest, off, cust } = await offerFor({ redemption: 'both' });

    const data = await page(off.token);
    await page(off.token, 'HEAD');

    expect(data).toMatchObject({
      restaurantName: rest.name,
      canRedeemInStore: true,
      optionCount: 1,
      redeemedAt: null,
      redeemedAgoMs: null,
      items: [{ description: off.items[0].description, canOrderOnline: true }]
    });
    // The URL is a bearer credential: the payload carries no token and no guest.
    const payload = JSON.stringify(data);
    expect(payload).not.toContain(off.token);
    expect(payload).not.toContain(cust.name);
    expect(await stampsOf(off.id)).toEqual(UNSTAMPED);
  });

  test('has the in-store door alone at a counter restaurant', async ({ db: _db }) => {
    const { off, gift } = await offerFor({ redemption: 'in-store', orderingUrl: null });

    expect(await page(off.token)).toMatchObject({
      canRedeemInStore: true,
      items: [{ canOrderOnline: false }]
    });
    expect(await online(off.token, gift)).toMatchObject({ kind: 'error', status: 404 });
    expect((await stampsOf(off.id)).clickedAt).toBeNull();
  });

  test('offers the online door only on gifts with somewhere to go', async ({ db: _db }) => {
    // A `both` restaurant with no ordering site yet, where one gift has its own link.
    const { off } = await offerFor({ redemption: 'both', orderingUrl: null }, [
      { description: 'A free starter' },
      { description: 'A free dessert', orderingUrl: 'https://order.example/items/dessert' }
    ]);
    const [starter, dessert] = off.items;

    expect((await page(off.token)).items.map((gift) => gift.canOrderOnline)).toEqual([false, true]);
    expect(await online(off.token, starter.id)).toMatchObject({ kind: 'error', status: 404 });
    expect(await online(off.token, dessert.id)).toMatchObject({
      location: 'https://order.example/items/dessert'
    });
  });

  test('draws a ticket per gift in issue order, then only the pick once there is one', async ({
    db: _db
  }) => {
    const { off } = await offerFor({ redemption: 'both' }, TWO);

    const choosing = await page(off.token);
    expect(choosing.items.map((gift) => [gift.description, gift.promoCode])).toEqual([
      ['A free starter', 'STARTER'],
      ['A free dessert', 'DESSERT']
    ]);

    await online(off.token, off.items[1].id);
    const picked = await page(off.token);
    expect(picked.optionCount).toBe(2);
    expect(picked.items.map((gift) => gift.description)).toEqual(['A free dessert']);
    // The other gift's text and code are gone from the payload, not just hidden.
    expect(JSON.stringify(picked)).not.toContain('STARTER');
  });

  test('still opens every door for a paused restaurant', async ({ db: _db }) => {
    // Pausing suppresses sends, not links already sitting in guests' inboxes.
    const counter = await offerFor({ redemption: 'both', pausedAt: new Date() });
    const onlineOnly = await offerFor({ pausedAt: new Date() });

    expect((await page(counter.off.token)).items[0].canOrderOnline).toBe(true);
    expect(await open(onlineOnly.off.token)).toMatchObject({
      location: onlineOnly.rest.orderingUrl
    });
  });

  test('scopes a posted gift to the token’s own offer at both doors', async ({ db: _db }) => {
    // The posted id is looked up inside the offer the token resolved to.
    const mine = await offerFor({ redemption: 'both' });
    const theirs = await offerFor({ redemption: 'both' });

    expect(await online(mine.off.token, theirs.gift)).toMatchObject({ kind: 'error', status: 404 });
    expect(await redeem(mine.off.token, theirs.gift)).toMatchObject({ kind: 'error', status: 404 });
    expect(await stampsOf(mine.off.id)).toEqual(UNSTAMPED);
    expect(await stampsOf(theirs.off.id)).toEqual(UNSTAMPED);
  });

  describe('the online door', () => {
    test('stamps the click and redirects, and the first click wins', async ({ db: _db }) => {
      const { rest, off, gift } = await offerFor({ redemption: 'both' });

      expect(await online(off.token, gift)).toMatchObject({
        kind: 'redirect',
        status: 302,
        location: rest.orderingUrl
      });
      const stamped = (await stampsOf(off.id)).clickedAt;
      expect(stamped).toBeInstanceOf(Date);

      expect(await online(off.token, gift)).toMatchObject({ kind: 'redirect', status: 302 });
      expect((await stampsOf(off.id)).clickedAt).toEqual(stamped);
    });

    // A lost stamp reminds a guest about a gift they used, so the write gets a
    // second try; failing twice still must not stop them ordering.
    test.for([
      ['stamps on the second try when the first write fails', 1, true],
      ['sends the guest on unstamped when the write fails twice', 2, false]
    ] as const)('%s', async ([, failures, stamped], { db }) => {
      const { rest, off, gift } = await offerFor({ redemption: 'both' });
      // `db` is shared with every other file this worker runs, so the spies come off.
      const broken = vi.spyOn(db, 'update');
      for (let i = 0; i < failures; i++) {
        broken.mockImplementationOnce(() => {
          throw new Error('connection reset');
        });
      }
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      onTestFinished(() => (broken.mockRestore(), logged.mockRestore()));

      expect(await online(off.token, gift)).toMatchObject({
        kind: 'redirect',
        location: rest.orderingUrl
      });
      expect((await stampsOf(off.id)).clickedAt !== null).toBe(stamped);
      expect(logged).toHaveBeenCalledTimes(stamped ? 0 : 1);
    });

    test('is a native form POST, because its redirect leaves the origin', async ({ db: _db }) => {
      // `enhance` would hand the redirect to goto(), which refuses another origin.
      const { off, gift } = await offerFor({ redemption: 'both' });
      const outcome = await online(off.token, gift);
      expect(outcome).toMatchObject({ kind: 'redirect', status: 302 });
      expect(new URL((outcome as { location: string }).location).origin).not.toBe(ORIGIN);

      const ticket = readFileSync('src/lib/components/guest/gift-ticket.svelte', 'utf8');
      // Brace-aware: an attribute such as `onsubmit={() => ...}` holds a `>`.
      const form = ticket
        .match(/<form\b(?:[^>{]|\{[^}]*\})*>/g)
        ?.find((tag) => tag.includes('action="?/online"'));
      expect(form).toMatch(/method="post"/);
      expect(form).not.toMatch(/use:enhance/);
    });
  });

  describe('the in-store door', () => {
    test('stamps the redemption once, picks the gift, and hands back its age', async ({
      db: _db
    }) => {
      const { off, gift } = await offerFor({ redemption: 'both' });

      const outcome = await redeem(off.token, gift);

      expect(outcome).toMatchObject({ kind: 'data', data: { redeemed: true, item: gift } });
      const { redeemedAgoMs } = (outcome as { data: { redeemedAgoMs: number } }).data;
      expect(redeemedAgoMs).toBeGreaterThanOrEqual(0);
      expect(redeemedAgoMs).toBeLessThan(5_000);
      // Redeeming is not clicking: the online door's stamp stays untouched.
      expect(await stampsOf(off.id)).toMatchObject({
        redeemedAt: expect.any(Date),
        chosenItemId: gift,
        clickedAt: null
      });
    });

    test('refuses a second tap and leaves the first stamp standing', async ({ db: _db }) => {
      const { off, gift } = await offerFor({ redemption: 'in-store' });
      await redeem(off.token, gift);
      const first = (await stampsOf(off.id)).redeemedAt;

      expect(await redeem(off.token, gift)).toMatchObject({
        kind: 'fail',
        status: 409,
        data: { item: gift, refused: 'redeemed' }
      });
      expect((await stampsOf(off.id)).redeemedAt).toEqual(first);
    });

    test('makes its gift the pick, so the other gift is refused at either door', async ({
      db: _db
    }) => {
      const { off } = await offerFor({ redemption: 'both' }, TWO);
      const [starter, dessert] = off.items;
      await redeem(off.token, dessert.id);

      const refusal = { kind: 'fail', status: 409, data: { item: starter.id, refused: 'chosen' } };
      expect(await redeem(off.token, starter.id)).toMatchObject(refusal);
      expect(await online(off.token, starter.id)).toMatchObject(refusal);
      expect(await stampsOf(off.id)).toMatchObject({ chosenItemId: dessert.id, clickedAt: null });
    });

    test('still redeems the pick after its online door was used', async ({ db: _db }) => {
      const { off } = await offerFor({ redemption: 'both' }, TWO);
      await online(off.token, off.items[0].id);

      expect(await redeem(off.token, off.items[0].id)).toMatchObject({
        kind: 'data',
        data: { redeemed: true }
      });
    });

    test('settles two gifts tapped from two stale pages: the first write wins', async ({
      db: _db
    }) => {
      // PGlite is single-connection, so the interleaving is written out: both
      // pages see a choice, then the online tap lands, then the in-store tap.
      const { off } = await offerFor({ redemption: 'both' }, TWO);
      const [starter, dessert] = off.items;
      expect((await page(off.token)).items).toHaveLength(2); // A's read
      expect((await page(off.token)).items).toHaveLength(2); // B's read

      expect(await online(off.token, starter.id)).toMatchObject({ kind: 'redirect' });
      expect(await redeem(off.token, dessert.id)).toMatchObject({
        kind: 'fail',
        status: 409,
        data: { refused: 'chosen' }
      });
      expect(await stampsOf(off.id)).toMatchObject({ chosenItemId: starter.id, redeemedAt: null });
    });

    test('leaves exactly one pick when two taps are in flight together', async ({ db: _db }) => {
      // Both statements are in flight at once; the conditional update lets one land.
      const { off } = await offerFor({ redemption: 'both' }, TWO);
      const [starter, dessert] = off.items;

      // One at each door, so only the pick, not the redemption stamp, can refuse the loser.
      const [tapped, redeemed] = await Promise.all([
        online(off.token, starter.id),
        redeem(off.token, dessert.id)
      ]);

      const onlineWon = tapped.kind === 'redirect';
      expect(onlineWon ? redeemed : tapped).toMatchObject({
        kind: 'fail',
        status: 409,
        data: { refused: 'chosen' }
      });
      expect(await stampsOf(off.id)).toMatchObject(
        onlineWon
          ? { chosenItemId: starter.id, redeemedAt: null }
          : { chosenItemId: dessert.id, redeemedAt: expect.any(Date), clickedAt: null }
      );
    });

    test('carries a redemption back through the load as its age, recent or old', async ({
      db: _db
    }) => {
      // A reload at the counter keeps the countdown.
      const recent = await offerFor({ redemption: 'both' });
      await redeem(recent.off.token, recent.gift);
      const { off: old } = await makeWelcomedOffer(
        { redeemedAt: new Date(Date.now() - 3 * HOUR) },
        { redemption: 'both' }
      );

      const now = await page(recent.off.token);
      expect(now.redeemedAt).toBeTypeOf('string');
      expect(now.redeemedAgoMs).toBeGreaterThanOrEqual(0);
      expect(now.redeemedAgoMs!).toBeLessThan(5_000);
      expect((await page(old.token)).redeemedAgoMs!).toBeGreaterThan(2 * HOUR);
    });

    test('counts misses per address, apart from the budget valid tokens draw on', async ({
      db: _db
    }) => {
      // Regression ac1bba00: sixty misses an hour per address, then a 429; a
      // valid token draws on its offer's budget, so junk from the venue's Wi-Fi
      // cannot disable the door for the room.
      const ip = '198.51.100.7';
      for (let i = 0; i < 60; i++) {
        expect(await redeem(`junk-${i}`, '', ip)).toMatchObject({ kind: 'error', status: 404 });
      }
      expect(await redeem('junk-61', '', ip)).toMatchObject({ kind: 'fail', status: 429 });

      const { off, gift } = await offerFor({ redemption: 'both' });
      expect(await redeem(off.token, gift, ip)).toMatchObject({
        kind: 'data',
        data: { redeemed: true }
      });
    });

    test('bounds one offer’s taps on a budget of its own', async ({ db: _db }) => {
      // Regressions ac1bba00 and e1598e40: the valid path's limit is per offer,
      // so one guest's taps never spend another's.
      const { off, gift } = await offerFor({ redemption: 'both' });
      const neighbour = await offerFor({ redemption: 'both' });
      // The first tap redeems; nine more are 409s against the same budget.
      await redeem(off.token, gift);
      for (let i = 0; i < 9; i++) {
        expect(await redeem(off.token, gift)).toMatchObject({ kind: 'fail', status: 409 });
      }

      expect(await redeem(off.token, gift)).toMatchObject({
        kind: 'fail',
        status: 429,
        data: { refused: 'limited' }
      });
      expect(await redeem(neighbour.off.token, neighbour.gift)).toMatchObject({ kind: 'data' });
    });
  });
});

describe('the call door', () => {
  test('is drawn only where there is an online door and a number', async ({ db: _db }) => {
    const both = await offerFor({ redemption: 'both', orderingPhone: PHONE });
    const silent = await offerFor({ redemption: 'both' });
    const counter = await offerFor({
      redemption: 'in-store',
      orderingUrl: null,
      orderingPhone: PHONE
    });

    expect((await page(both.off.token)).callPhone).toBe(PHONE);
    expect((await page(silent.off.token)).callPhone).toBeNull();
    expect((await page(counter.off.token)).callPhone).toBeNull();
    // A crafted call at a counter restaurant is a dead end, and stamps nothing.
    expect(await call(counter.off.token, counter.gift)).toMatchObject({
      kind: 'error',
      status: 404
    });
    expect(await stampsOf(counter.off.id)).toEqual(UNSTAMPED);
  });

  test('gives an online-only link with one answer the page, stamping nothing on a GET', async ({
    db: _db
  }) => {
    // Two answers now: the ticket re-fetches after a call, and a redirect would
    // send the guest to the ordering site mid-call.
    const { off } = await offerFor({ orderingPhone: PHONE });

    expect(await page(off.token)).toMatchObject({
      callPhone: PHONE,
      optionCount: 1,
      canRedeemInStore: false,
      items: [{ canOrderOnline: true }]
    });
    expect(await open(off.token, { method: 'HEAD' })).toMatchObject({ kind: 'data' });
    expect(await stampsOf(off.id)).toEqual(UNSTAMPED);

    // With nowhere to send an online order, the call door stands alone.
    const phoneOnly = await offerFor({ orderingPhone: PHONE, orderingUrl: null });
    expect(await page(phoneOnly.off.token)).toMatchObject({
      callPhone: PHONE,
      items: [{ canOrderOnline: false }]
    });
  });

  test('stamps the call as a click and the pick in one write, and the first call wins', async ({
    db: _db
  }) => {
    const { off, gift } = await offerFor({ redemption: 'both', orderingPhone: PHONE });

    expect(await call(off.token, gift)).toMatchObject({
      kind: 'data',
      data: { called: true, item: gift }
    });
    const first = await stampsOf(off.id);
    expect(first).toMatchObject({
      clickedAt: expect.any(Date),
      calledAt: expect.any(Date),
      chosenItemId: gift,
      redeemedAt: null
    });
    // One statement: a call is the click, so the two instants are the same.
    expect(first.calledAt).toEqual(first.clickedAt);

    expect(await call(off.token, gift)).toMatchObject({ kind: 'data' });
    expect(await stampsOf(off.id)).toEqual(first);
    // A later online tap keeps the first click, which was the call.
    expect(await online(off.token, gift)).toMatchObject({ kind: 'redirect' });
    expect(await stampsOf(off.id)).toEqual(first);
  });

  test('makes its gift the pick: the page shows it alone, and the other gift is refused', async ({
    db: _db
  }) => {
    const { off } = await offerFor({ orderingPhone: PHONE }, TWO);
    const [starter, dessert] = off.items;

    await call(off.token, dessert.id);

    expect((await page(off.token)).items.map((gift) => gift.description)).toEqual([
      'A free dessert'
    ]);
    expect(await call(off.token, starter.id)).toMatchObject({
      kind: 'fail',
      status: 409,
      data: { item: starter.id, refused: 'chosen' }
    });
    expect((await stampsOf(off.id)).chosenItemId).toBe(dessert.id);
  });

  test('scopes a posted gift to the token’s own offer', async ({ db: _db }) => {
    const mine = await offerFor({ redemption: 'both', orderingPhone: PHONE });
    const theirs = await offerFor({ redemption: 'both', orderingPhone: PHONE });

    expect(await call(mine.off.token, theirs.gift)).toMatchObject({ kind: 'error', status: 404 });
    expect(await stampsOf(mine.off.id)).toEqual(UNSTAMPED);
    expect(await stampsOf(theirs.off.id)).toEqual(UNSTAMPED);
  });

  test('is a native form like the online door, enhanced to dial from inside the tap', async ({
    db: _db
  }) => {
    // A tap before hydration still stamps and picks; the printed number is a
    // tel: link that submits the same form, and dials on its own without scripts.
    const ticket = readFileSync('src/lib/components/guest/gift-ticket.svelte', 'utf8');
    const form = ticket
      .match(/<form\b(?:[^>{]|\{[^}]*\})*>/g)
      ?.find((tag) => tag.includes('action="?/call"'));
    expect(form).toMatch(/method="post"/);
    expect(form).toMatch(/use:enhance=\{trackCall\}/);
    expect(ticket).toMatch(/window\.location\.href = `tel:\$\{callPhone\}`/);
    // The printed number dials through the same form, so its tap is stamped too.
    const number = ticket.match(
      /href="tel:\{callPhone\}"[\s\S]*?\{formatPhone\(callPhone\)\}/
    )?.[0];
    expect(number).toMatch(/requestSubmit\(\)/);
  });
});

describe('the refer-a-friend button on the offer page', () => {
  /** An in-store restaurant (so the link renders a page), its programme, and one guest's welcome offer. */
  async function guestWith(
    opts: {
      rest?: Parameters<typeof makeRestaurant>[0];
      referral?: Parameters<typeof makeReferral>[1] | false;
      rewards?: Parameters<typeof makeReferral>[2];
      partner?: boolean;
    } = {}
  ) {
    const rest = await makeRestaurant({ redemption: 'in-store', ...opts.rest });
    const { campaign: welcome } = await makeWelcome(rest.id);
    const referral =
      opts.referral === false
        ? null
        : (await makeReferral(rest.id, opts.referral, opts.rewards)).campaign;
    const partner = opts.partner ? await makePartner(rest.id) : null;
    const cust = await makeCustomer(rest.id, { partnerId: partner?.id ?? null });
    const off = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });
    return { rest, referral, cust, off };
  }

  test('hands a guest who joined at the restaurant their code and the reward, and no more', async ({
    db: _db
  }) => {
    const { cust, off } = await guestWith();

    const data = await page(off.token);

    expect(data.refer).toEqual({ code: cust.referralCode, reward: '$5 off $15' });
    const payload = JSON.stringify(data);
    expect(payload).not.toContain(cust.id);
    expect(payload).not.toContain(cust.email);
  });

  test('offers nothing to a guest who joined through a partner code', async ({ db: _db }) => {
    const { off } = await guestWith({ partner: true });
    expect((await page(off.token)).refer).toBeNull();
  });

  test('offers nothing while the programme is off, absent, or has no reward', async ({
    db: _db
  }) => {
    const offers = [
      (await guestWith({ referral: { status: 'draft' } })).off,
      (await guestWith({ referral: false })).off,
      (await guestWith({ rewards: [{ retiredAt: new Date() }] })).off
    ];
    for (const off of offers) expect((await page(off.token)).refer).toBeNull();
  });

  test('offers nothing on the demo, or at a paused restaurant', async ({ db: _db }) => {
    const offers = [
      (await guestWith({ rest: { isDemo: true } })).off,
      (await guestWith({ rest: { pausedAt: new Date() } })).off
    ];
    for (const off of offers) expect((await page(off.token)).refer).toBeNull();
  });

  test('stops offering once the guest has earned every reward they can', async ({ db: _db }) => {
    const { rest, referral, cust, off } = await guestWith({ referral: { rewardCap: 1 } });
    expect((await page(off.token)).refer).not.toBeNull();

    const friend = await makeCustomer(rest.id, { referredByCustomerId: cust.id });
    await makeRun(referral!.id, { status: 'done', runKey: rewardRunKey(cust.id, friend.id) });

    expect((await page(off.token)).refer).toBeNull();
  });
});
