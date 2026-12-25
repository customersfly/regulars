import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import {
  makeCampaign,
  makeCustomer,
  makeOffer,
  makeOfferItems,
  makeRestaurant,
  makeTemplate,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { offer, type Restaurant } from './db/schema.ts';
import { openOffer, redeem, reviewDestination, stampCall, stampClick } from './doors.ts';

const SITE = 'https://order.example/kitchen';
const IP = '203.0.113.7';

/** An offer at a restaurant with `values`, carrying `gifts`. */
async function scene(
  values: Partial<Restaurant>,
  gifts: { description: string; orderingUrl?: string | null }[] = [{ description: 'A dessert' }],
) {
  const r = await makeRestaurant({ orderingUrl: SITE, ...values });
  const issued = await makeOffer(await makeCustomer(r), await makeCampaign(r));
  const items = await makeOfferItems(issued, gifts);
  const read = async () => (await db().select().from(offer).where(eq(offer.id, issued.id)))[0];
  return { r, token: issued.token, items, read };
}

const TWO = [
  { description: 'A dessert' },
  { description: 'A drink', orderingUrl: 'https://drinks.example' },
];

test('an unknown token is a dead end at every door', async ({ db: _db }) => {
  expect(await openOffer('nope', { prefetch: false })).toEqual({ kind: 'gone' });
  expect(await stampClick('nope', 'x')).toEqual({ kind: 'gone' });
  expect(await stampCall('nope', 'x')).toEqual({ kind: 'gone' });
  expect(await redeem('nope', 'x', IP)).toEqual({ kind: 'gone' });
  expect(await reviewDestination('nope')).toBeNull();
});

describe('an online-only offer', () => {
  test('with one answer and no phone redirects, stamping the click and the pick', async ({
    db: _db,
  }) => {
    const { token, items, read } = await scene({ redemption: 'online' });

    expect(await openOffer(token, { prefetch: true })).toEqual({ kind: 'redirect', to: SITE });
    expect((await read()).clickedAt).toBeNull();

    expect(await openOffer(token, { prefetch: false })).toEqual({ kind: 'redirect', to: SITE });
    expect(await read()).toMatchObject({ chosenItemId: items[0].id, redeemedAt: null });
    expect((await read()).clickedAt).not.toBeNull();
  });

  test('with a phone always opens the page, stamping nothing', async ({ db: _db }) => {
    const { token, read } = await scene({ redemption: 'online', orderingPhone: '+12125550142' });
    const opened = await openOffer(token, { prefetch: false });
    expect(opened.kind === 'page' && opened.view.callPhone).toBe('+12125550142');
    expect((await read()).clickedAt).toBeNull();
  });

  test('with nowhere to send the guest is a dead end', async ({ db: _db }) => {
    const one = await scene({ redemption: 'online', orderingUrl: null });
    const two = await scene({ redemption: 'online', orderingUrl: null }, [
      { description: 'A' },
      { description: 'B' },
    ]);
    expect(await openOffer(one.token, { prefetch: false })).toEqual({ kind: 'gone' });
    expect(await openOffer(two.token, { prefetch: false })).toEqual({ kind: 'gone' });
  });

  test('with a choice shows the page; the first door picks, and the pick cannot change', async ({
    db: _db,
  }) => {
    const { token, items, read } = await scene({ redemption: 'online' }, TWO);
    const opened = await openOffer(token, { prefetch: false });
    expect(opened.kind === 'page' && opened.view.items).toHaveLength(2);

    expect(await stampClick(token, items[1].id)).toEqual({
      kind: 'redirect',
      to: 'https://drinks.example',
    });
    const first = (await read()).clickedAt;
    expect(await stampClick(token, items[1].id)).toMatchObject({ kind: 'redirect' });
    expect(await stampClick(token, items[0].id)).toMatchObject({ reason: 'chosen' });
    expect(await read()).toMatchObject({ chosenItemId: items[1].id, clickedAt: first });

    // Opening again goes straight to the pick.
    expect(await openOffer(token, { prefetch: false })).toEqual({
      kind: 'redirect',
      to: 'https://drinks.example',
    });
  });

  test('has no in-store door', async ({ db: _db }) => {
    const { token, items } = await scene({ redemption: 'online' });
    expect(await redeem(token, items[0].id, IP)).toEqual({ kind: 'gone' });
  });
});

describe('an offer with an in-store door', () => {
  test('opens on a page and stamps nothing until a door is used', async ({ db: _db }) => {
    const { token, read } = await scene({ redemption: 'both' }, TWO);
    const opened = await openOffer(token, { prefetch: false });
    expect(opened).toMatchObject({ kind: 'page', view: { canRedeemInStore: true } });
    expect(await read()).toMatchObject({ clickedAt: null, redeemedAt: null, chosenItemId: null });
  });

  test('redeems once, makes the gift the pick, and refuses a second tap or another gift', async ({
    db: _db,
  }) => {
    const { token, items, read } = await scene({ redemption: 'in-store' }, TWO);

    expect(await redeem(token, items[0].id, IP)).toMatchObject({ kind: 'redeemed' });
    const first = await read();
    expect(first.chosenItemId).toBe(items[0].id);

    expect(await redeem(token, items[0].id, IP)).toMatchObject({ reason: 'redeemed' });
    expect(await redeem(token, items[1].id, IP)).toMatchObject({ reason: 'chosen' });
    expect(await read()).toEqual(first);

    const opened = await openOffer(token, { prefetch: false });
    expect(opened.kind === 'page' && opened.view.items.map((i) => i.id)).toEqual([items[0].id]);
  });

  test('in `both` mode lets the pick use both doors', async ({ db: _db }) => {
    const { token, items, read } = await scene({ redemption: 'both' });
    expect(await redeem(token, items[0].id, IP)).toMatchObject({ kind: 'redeemed' });
    expect(await stampClick(token, items[0].id)).toEqual({ kind: 'redirect', to: SITE });
    const used = await read();
    expect(used.clickedAt).not.toBeNull();
    expect(used.redeemedAt).not.toBeNull();
  });

  test('refuses a gift of another offer at every door', async ({ db: _db }) => {
    const mine = await scene({ redemption: 'both', orderingPhone: '+12125550142' });
    const theirs = await scene({ redemption: 'both' });
    const foreign = theirs.items[0].id;
    expect(await stampClick(mine.token, foreign)).toEqual({ kind: 'gone' });
    expect(await stampCall(mine.token, foreign)).toEqual({ kind: 'gone' });
    expect(await redeem(mine.token, foreign, IP)).toEqual({ kind: 'gone' });
    expect((await mine.read()).chosenItemId).toBeNull();
  });

  test('two taps on two gifts at once leave one pick', async ({ db: _db }) => {
    const { token, items, read } = await scene({ redemption: 'both' }, TWO);
    const outcomes = await Promise.all([
      redeem(token, items[0].id, IP),
      stampClick(token, items[1].id),
    ]);
    const landed = outcomes.filter((o) => o.kind !== 'refused');
    expect(landed).toHaveLength(1);
    expect([items[0].id, items[1].id]).toContain((await read()).chosenItemId);
  });

  test('bounds one offer’s taps', async ({ db: _db }) => {
    const { token, items } = await scene({ redemption: 'in-store' });
    for (let n = 0; n < 10; n++) await redeem(token, items[0].id, IP);
    expect(await redeem(token, items[0].id, IP)).toMatchObject({ reason: 'limited' });
  });
});

test('a call is a click with its own stamp, picks the gift, and the first call wins', async ({
  db: _db,
}) => {
  const { token, items, read } = await scene(
    { redemption: 'online', orderingPhone: '+12125550142' },
    TWO,
  );

  expect(await stampCall(token, items[0].id)).toEqual({ kind: 'called' });
  const first = await read();
  expect(first.chosenItemId).toBe(items[0].id);
  expect(first.calledAt).not.toBeNull();
  expect(first.clickedAt).toEqual(first.calledAt);

  expect(await stampCall(token, items[0].id)).toEqual({ kind: 'called' });
  expect(await stampCall(token, items[1].id)).toMatchObject({ reason: 'chosen' });
  expect(await read()).toEqual(first);

  const counter = await scene({ redemption: 'in-store', orderingPhone: '+12125550142' });
  expect(await stampCall(counter.token, counter.items[0].id)).toEqual({ kind: 'gone' });
});

test('the review link resolves the offer’s own restaurant, and nothing once cleared', async ({
  db: _db,
}) => {
  const review = 'https://g.page/r/kitchen/review';
  const { token } = await scene({ googleReviewUrl: review });
  await scene({ googleReviewUrl: 'https://g.page/r/other/review' });
  expect(await reviewDestination(token)).toBe(review);

  const bare = await scene({});
  expect(await reviewDestination(bare.token)).toBeNull();
});

test('the offer page asks a direct guest to refer a friend once there is a programme', async ({
  db: _db,
}) => {
  const { r, token } = await scene({ redemption: 'in-store' });
  const page = async () => {
    const opened = await openOffer(token, { prefetch: false });
    return opened.kind === 'page' ? opened.view.refer : undefined;
  };
  expect(await page()).toBeNull();

  const programme = await makeCampaign(r, { type: 'referral' });
  await makeTemplate(r, { campaignId: programme.id, description: '$5 off $15' });
  expect(await page()).toMatchObject({ reward: '$5 off $15' });
});
