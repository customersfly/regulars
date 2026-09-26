import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeOffer, makeWelcomedGuest } from '../../tests/support/seed';
import { offer } from './db/schema';
import { openOffer, redeemInStore, redeemOffer, stampClick, useOnline } from './offer-doors';

/**
 * The doors through their own interface: what opening a link does, each door's
 * outcome, and the conditional UPDATEs behind "one-time use" and the pick. The
 * route's specs drive the same rules through HTTP.
 */

async function stampsOf(id: string) {
  const db = await testDb();
  const [row] = await db
    .select({ redeemedAt: offer.redeemedAt, chosenItemId: offer.chosenItemId })
    .from(offer)
    .where(eq(offer.id, id))
    .limit(1);
  return row;
}

async function freshOffer() {
  const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' });
  return makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
}

/** A guest with two gifts to pick from. */
async function twoGiftOffer() {
  const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' }, {}, {}, [
    { description: 'A free starter' },
    { description: 'A free dessert' }
  ]);
  return makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
}

describe('redeemOffer', () => {
  beforeEach(resetDb);

  it('stamps an unredeemed gift, picks it, and hands back the instant it wrote', async () => {
    const off = await freshOffer();

    const result = await redeemOffer(off.id, off.items[0].id);

    expect(result.ok).toBe(true);
    const stored = await stampsOf(off.id);
    expect(stored.redeemedAt).toBeInstanceOf(Date);
    expect(result.ok && result.redeemedAt.getTime()).toBe(stored.redeemedAt!.getTime());
    expect(stored.chosenItemId).toBe(off.items[0].id);
  });

  it('refuses a second redemption and leaves the first stamp standing', async () => {
    const off = await freshOffer();
    await redeemOffer(off.id, off.items[0].id);
    const first = (await stampsOf(off.id)).redeemedAt;

    const again = await redeemOffer(off.id, off.items[0].id);

    expect(again).toEqual({ ok: false, reason: 'redeemed' });
    expect((await stampsOf(off.id)).redeemedAt).toEqual(first);
  });

  it('settles a race in the database: claim A, claim B, one wins', async () => {
    // PGlite is single-connection, so a genuine interleaving cannot be reproduced;
    // the sequence is written out instead.
    const off = await freshOffer();
    expect((await stampsOf(off.id)).redeemedAt).toBeNull(); // A's read
    expect((await stampsOf(off.id)).redeemedAt).toBeNull(); // B's read

    const a = await redeemOffer(off.id, off.items[0].id);
    const b = await redeemOffer(off.id, off.items[0].id);

    expect(a.ok).toBe(true);
    expect(b).toEqual({ ok: false, reason: 'redeemed' });
  });

  it('leaves a clicked offer redeemable on the gift that was clicked', async () => {
    // Neither stamp spends the other.
    const { rest, welcome, cust } = await makeWelcomedGuest({ redemption: 'both' });
    const off = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: new Date() }
    );

    expect((await redeemOffer(off.id, off.items[0].id)).ok).toBe(true);
  });

  it('refuses the other gift once one was picked online, and writes nothing', async () => {
    const off = await twoGiftOffer();
    const [starter, dessert] = off.items;
    expect(await stampClick(off.id, dessert.id)).toBe(true);

    expect(await redeemOffer(off.id, starter.id)).toEqual({ ok: false, reason: 'chosen' });
    expect(await stampsOf(off.id)).toEqual({ redeemedAt: null, chosenItemId: dessert.id });
  });

  it('refuses the other gift once one was redeemed, naming the pick as the reason', async () => {
    const off = await twoGiftOffer();
    const [starter, dessert] = off.items;

    expect((await redeemOffer(off.id, starter.id)).ok).toBe(true);
    expect(await redeemOffer(off.id, dessert.id)).toEqual({ ok: false, reason: 'chosen' });
    expect((await stampsOf(off.id)).chosenItemId).toBe(starter.id);
  });

  it('refuses a gift that belongs to another offer', async () => {
    // The ownership check inside the write is what stops a posted id becoming someone else's pick.
    const mine = await freshOffer();
    const theirs = await freshOffer();

    expect((await redeemOffer(mine.id, theirs.items[0].id)).ok).toBe(false);
    expect(await stampsOf(mine.id)).toEqual({ redeemedAt: null, chosenItemId: null });
    expect(await stampsOf(theirs.id)).toEqual({ redeemedAt: null, chosenItemId: null });
  });

  it('does nothing for an id that names no offer', async () => {
    expect(await redeemOffer('no-such-offer', 'no-such-item')).toEqual({
      ok: false,
      reason: 'redeemed'
    });
  });
});

describe('stampClick', () => {
  beforeEach(resetDb);

  it('picks the tapped gift and stamps the offer’s click in one write', async () => {
    const off = await twoGiftOffer();

    expect(await stampClick(off.id, off.items[1].id)).toBe(true);

    expect((await stampsOf(off.id)).chosenItemId).toBe(off.items[1].id);
    expect(await clickedAt(off.id)).toBeInstanceOf(Date);
  });

  it('accepts a repeat tap on the pick and keeps the first click', async () => {
    const off = await twoGiftOffer();
    await stampClick(off.id, off.items[1].id);
    const first = await clickedAt(off.id);

    expect(await stampClick(off.id, off.items[1].id)).toBe(true);
    expect(await clickedAt(off.id)).toEqual(first);
  });

  it('refuses the other gift after the pick', async () => {
    const off = await twoGiftOffer();
    await stampClick(off.id, off.items[1].id);

    expect(await stampClick(off.id, off.items[0].id)).toBe(false);
    expect((await stampsOf(off.id)).chosenItemId).toBe(off.items[1].id);
  });

  it('refuses a gift from another offer, and picks nothing on either', async () => {
    const mine = await twoGiftOffer();
    const theirs = await twoGiftOffer();

    expect(await stampClick(mine.id, theirs.items[0].id)).toBe(false);
    expect(await clickedAt(mine.id)).toBeNull();
    expect((await stampsOf(mine.id)).chosenItemId).toBeNull();
  });
});

/** An offer at a restaurant with these doors, and gifts with or without links of their own. */
async function offerAt(
  redemption: 'online' | 'in-store' | 'both',
  templates: { description: string; orderingUrl?: string | null }[] = [{ description: 'A gift' }],
  orderingUrl: string | null = 'https://order.test/menu'
) {
  const { rest, welcome, cust } = await makeWelcomedGuest(
    { redemption, orderingUrl },
    {},
    {},
    templates
  );
  return makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });
}

async function clickedAt(id: string) {
  const db = await testDb();
  const [row] = await db.select({ at: offer.clickedAt }).from(offer).where(eq(offer.id, id));
  return row.at;
}

describe('openOffer', () => {
  beforeEach(resetDb);

  it('sends an online-only guest with one gift straight on, stamped', async () => {
    const off = await offerAt('online');
    expect(await openOffer(off.token, { prefetch: false })).toEqual({
      kind: 'redirect',
      to: 'https://order.test/menu'
    });
    expect(await clickedAt(off.id)).toBeInstanceOf(Date);
  });

  it('lets a prefetch through without a stamp', async () => {
    const off = await offerAt('online');
    expect(await openOffer(off.token, { prefetch: true })).toMatchObject({ kind: 'redirect' });
    expect(await clickedAt(off.id)).toBeNull();
  });

  it('shows the page while there is a choice, or an in-store door', async () => {
    const choice = await offerAt('online', [{ description: 'A' }, { description: 'B' }]);
    const counter = await offerAt('in-store');

    const shown = await openOffer(choice.token, { prefetch: false });
    expect(shown).toMatchObject({
      kind: 'page',
      view: { optionCount: 2, canRedeemInStore: false }
    });
    expect(await openOffer(counter.token, { prefetch: false })).toMatchObject({
      kind: 'page',
      view: { canRedeemInStore: true }
    });
  });

  it('is gone for an unknown token, or an online-only gift with nowhere to go', async () => {
    const nowhere = await offerAt('online', [{ description: 'A' }], null);
    expect(await openOffer('no-such-token', { prefetch: false })).toEqual({ kind: 'gone' });
    expect(await openOffer(nowhere.token, { prefetch: false })).toEqual({ kind: 'gone' });
  });

  it('never puts the token or the guest in the page', async () => {
    const off = await offerAt('both');
    const shown = await openOffer(off.token, { prefetch: false });
    expect(JSON.stringify(shown)).not.toContain(off.token);
  });
});

describe('useOnline', () => {
  beforeEach(resetDb);

  it('sends the guest to the gift’s own link before the restaurant’s', async () => {
    const off = await offerAt('both', [
      { description: 'A', orderingUrl: 'https://order.test/a' },
      { description: 'B' }
    ]);
    expect(await useOnline(off.token, off.items[0].id)).toEqual({
      kind: 'redirect',
      to: 'https://order.test/a'
    });
  });

  it('refuses the other gift once one is picked, naming it', async () => {
    const off = await offerAt('both', [{ description: 'A' }, { description: 'B' }]);
    await useOnline(off.token, off.items[0].id);
    expect(await useOnline(off.token, off.items[1].id)).toMatchObject({
      kind: 'refused',
      reason: 'chosen',
      item: off.items[1].id
    });
  });

  it('is gone at an in-store-only restaurant', async () => {
    const off = await offerAt('in-store');
    expect(await useOnline(off.token, off.items[0].id)).toEqual({ kind: 'gone' });
  });
});

describe('redeemInStore', () => {
  beforeEach(resetDb);

  it('redeems once, with the age at response time', async () => {
    const off = await offerAt('in-store');
    const first = await redeemInStore(off.token, off.items[0].id, '203.0.113.7');
    expect(first).toMatchObject({ kind: 'redeemed', item: off.items[0].id });
    expect(await redeemInStore(off.token, off.items[0].id, '203.0.113.7')).toMatchObject({
      kind: 'refused',
      reason: 'redeemed'
    });
  });

  it('is gone at an online-only restaurant, where a POST is crafted', async () => {
    const off = await offerAt('online');
    expect(await redeemInStore(off.token, off.items[0].id, '203.0.113.7')).toEqual({
      kind: 'gone'
    });
  });

  it('limits one offer’s taps, and a miss per address', async () => {
    const off = await offerAt('in-store', [{ description: 'A' }, { description: 'B' }]);
    for (let i = 0; i < 10; i++) await redeemInStore(off.token, off.items[1].id, '203.0.113.7');
    expect(await redeemInStore(off.token, off.items[0].id, '203.0.113.7')).toMatchObject({
      kind: 'refused',
      reason: 'limited'
    });

    for (let i = 0; i < 60; i++) await redeemInStore('no-such-token', 'x', '198.51.100.1');
    expect(await redeemInStore('no-such-token', 'x', '198.51.100.1')).toMatchObject({
      kind: 'limited'
    });
  });
});
