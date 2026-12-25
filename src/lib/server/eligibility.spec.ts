import { and, eq, inArray } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import {
  makeCampaign,
  makeCustomer,
  makeMessage,
  makeOffer,
  makeRestaurant,
} from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { customer, offer, restaurant, type Channels } from './db/schema.ts';
import {
  canEmail,
  canSms,
  notSentForOffer,
  offerAwaits,
  offerBlocksSend,
  owedOn,
  reachableOn,
  restaurantAutomates,
} from './eligibility.ts';

// Who may be sent what, as row predicates and as SQL. Each SQL form is checked against its row
// form over the same guests, so a selection and a re-check cannot disagree.

const NOW = new Date();

/** One guest per consent state: email on or off, SMS consented, opted out, or never asked. */
async function guests() {
  const r = await makeRestaurant();
  const states = {
    both: { smsConsentAt: NOW },
    emailOnly: {},
    smsOnly: { emailOptedOutAt: NOW, smsConsentAt: NOW },
    stopped: { emailOptedOutAt: NOW, smsConsentAt: NOW, smsOptedOutAt: NOW },
  };
  const made = await Promise.all(
    Object.entries(states).map(
      async ([name, values]) => [name, await makeCustomer(r, values)] as const,
    ),
  );
  return { r, byName: Object.fromEntries(made) };
}

async function selected(where: ReturnType<typeof reachableOn>, ids: string[]) {
  const rows = await db()
    .select({ id: customer.id })
    .from(customer)
    .innerJoin(offer, eq(offer.customerId, customer.id))
    .where(and(inArray(customer.id, ids), where));
  return rows.map((row) => row.id).sort();
}

describe('reachability', () => {
  test.for(['email', 'sms', 'both'] as const)(
    'reachableOn(%s) selects exactly the guests the row predicates allow',
    async (channels: Channels, { db: _db }) => {
      const { r, byName } = await guests();
      const welcome = await makeCampaign(r);
      for (const g of Object.values(byName)) await makeOffer(g, welcome);
      const all = Object.values(byName);

      const expected = all
        .filter(
          (g) => (channels !== 'sms' && canEmail(r, g)) || (channels !== 'email' && canSms(r, g)),
        )
        .map((g) => g.id)
        .sort();
      expect(
        await selected(
          reachableOn(channels),
          all.map((g) => g.id),
        ),
      ).toEqual(expected);
    },
  );

  test('a paused restaurant can send nothing, a demo or paused one runs no automations', async ({
    db: _db,
  }) => {
    const live = await makeRestaurant();
    const paused = await makeRestaurant({ pausedAt: NOW });
    await makeRestaurant({ isDemo: true });
    const g = await makeCustomer(live, { smsConsentAt: NOW });
    expect([canEmail(paused, g), canSms(paused, g), canEmail(live, g)]).toEqual([
      false,
      false,
      true,
    ]);

    const rows = await db()
      .select({ id: restaurant.id })
      .from(restaurant)
      .where(restaurantAutomates());
    expect(rows.map((row) => row.id)).toEqual([live.id]);
  });
});

describe('owed', () => {
  test('a guest is owed per channel: an email sent leaves the text still owed', async ({
    db: _db,
  }) => {
    const { r, byName } = await guests();
    const welcome = await makeCampaign(r);
    const issued = await makeOffer(byName.both, welcome);
    const owed = () => selected(owedOn('both', notSentForOffer('reminder')), [byName.both.id]);

    expect(await owed()).toEqual([byName.both.id]);
    await makeMessage(byName.both, welcome, { offerId: issued.id, kind: 'reminder' });
    expect(await owed()).toEqual([byName.both.id]);
    // A failed row blocks too: sending it again is a person's call.
    await makeMessage(byName.both, welcome, {
      offerId: issued.id,
      kind: 'reminder',
      channel: 'sms',
      recipient: byName.both.phone,
      status: 'failed',
    });
    expect(await owed()).toEqual([]);
  });

  test('a closed channel owes nothing on it', async ({ db: _db }) => {
    const { r, byName } = await guests();
    const welcome = await makeCampaign(r);
    await makeOffer(byName.smsOnly, welcome);
    const open = { email: true, sms: false };
    expect(
      await selected(owedOn('both', notSentForOffer('reminder'), open), [byName.smsOnly.id]),
    ).toEqual([]);
  });
});

test('offerAwaits agrees with offerBlocksSend: reminders chase unused offers, reviews follow use', async ({
  db: _db,
}) => {
  const r = await makeRestaurant();
  const welcome = await makeCampaign(r);
  const stamps = [
    { clickedAt: null, redeemedAt: null },
    { clickedAt: NOW, redeemedAt: null },
    { clickedAt: null, redeemedAt: NOW },
  ];
  const offers = [];
  for (const s of stamps) offers.push(await makeOffer(await makeCustomer(r), welcome, s));

  for (const kind of ['reminder', 'review-request'] as const) {
    const rows = await db()
      .select({ id: offer.id })
      .from(offer)
      .where(and(eq(offer.restaurantId, r.id), offerAwaits(kind)));
    const expected = offers.filter((o) => offerBlocksSend(kind, o) === null).map((o) => o.id);
    expect(rows.map((row) => row.id).sort(), kind).toEqual(expected.sort());
  }
  expect(offerBlocksSend('reminder', stamps[1])).toBe('offer-used');
  expect(offerBlocksSend('review-request', stamps[0])).toBe('offer-unused');
});
