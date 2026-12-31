import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { DEMO_OFFER_COOKIE } from '#lib/demo.js';
import { addDays } from '#lib/dashboard/series.js';
import { demoProgress, resumeStep } from '#lib/components/demo/steps.js';
import { DAY_MS } from '#lib/wall-clock.js';
import { db } from '#lib/server/db/index.js';
import {
  campaign,
  customer,
  demoLead,
  offer,
  offerTemplate,
  restaurant,
} from '#lib/server/db/schema.js';
import { fakeEvent } from '../../tests/support/request.ts';
import { makeCampaign, makeCustomer, makeOffer, makeRestaurant } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { sampleHistory } from './demo-baseline.ts';
import {
  captureLead,
  demoMessages,
  demoResults,
  demoVisit,
  demoVisitor,
  ensureDemoRestaurant,
  purgeDemo,
} from './demo.ts';
import { enroll } from './enrollment.ts';
import { giftsOf } from './offers.ts';

const welcomeOf = async (restaurantId: string) =>
  (
    await db()
      .select()
      .from(campaign)
      .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, 'welcome')))
  )[0];

/** A demo guest who joined `daysAgo` with their welcome offer, as a signup leaves them. */
async function demoGuest(daysAgo = 0) {
  const r = await ensureDemoRestaurant();
  const guest = await makeCustomer(r, { createdAt: new Date(Date.now() - daysAgo * DAY_MS) });
  const held = await makeOffer(guest, await welcomeOf(r.id));
  return { r, guest, offer: held };
}

describe('ensureDemoRestaurant', () => {
  test('two callers who both find nothing build one restaurant, once', async ({ db }) => {
    // Both miss the fast path before either writes: the slug's index makes the second wait,
    // lose, and read the first's finished restaurant.
    const [a, b] = await Promise.all([ensureDemoRestaurant(), ensureDemoRestaurant()]);
    const again = await ensureDemoRestaurant();

    expect(a.id).toBe(b.id);
    expect(again.id).toBe(a.id);
    expect(a).toMatchObject({ isDemo: true, redemption: 'both', orderingUrl: '/demo/ordering' });
    expect(await db.select().from(restaurant)).toHaveLength(1);
    const types = (await db.select().from(campaign)).map((c) => c.type).sort();
    expect(types).toEqual(['birthday', 'referral', 'welcome']);
    const welcome = await welcomeOf(a.id);
    const gifts = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.campaignId, welcome.id));
    expect(gifts.map((g) => g.promoCode).sort()).toEqual(['PROSECCO', 'TIRAMISU']);
  });

  test('never takes over a real restaurant that holds the slug', async ({ db: _db }) => {
    await makeRestaurant({ slug: 'trattoria-sole' });
    await expect(ensureDemoRestaurant()).rejects.toThrow(/real restaurant/);
  });
});

describe('the demo dashboard', () => {
  it('keeps the sample consistent with itself, day by day', () => {
    const today = '2026-12-06';
    const sample = sampleHistory(today);
    expect(sampleHistory(today)).toEqual(sample);
    sample.signups.forEach(({ day, value }, i) => {
      expect(day).toBe(addDays(today, i - (sample.signups.length - 1)));
      expect(sample.clicks[i].value + sample.redemptions[i].value).toBeLessThanOrEqual(value);
    });
  });

  test('lays real rows over the sample, and the visitor’s doors move the figures', async ({
    db,
  }) => {
    const { r, offer: held } = await demoGuest();

    const before = await demoResults(r, await demoVisitor(r.id, held.token));
    await db.update(offer).set({ clickedAt: new Date() }).where(eq(offer.id, held.id));
    const after = await demoResults(r, await demoVisitor(r.id, held.token));

    for (const { stats } of [before, after]) {
      expect(stats.clicked + stats.redeemed).toBeLessThanOrEqual(stats.signups);
      expect(stats.used).toBeLessThanOrEqual(stats.issued);
      expect(stats.rate).toBe(stats.used / stats.issued);
    }
    expect(after.stats.signups).toBe(before.stats.signups);
    expect(after.stats.clicked).toBe(before.stats.clicked + 1);
    expect(after.stats.used).toBe(before.stats.used + 1);
    const today = (s: typeof after.stats) => s.history.clicks.at(-1)!.value;
    expect(today(after.stats)).toBe(today(before.stats) + 1);
    expect(after.activity[0]).toMatchObject({ id: 'you-click', title: 'Offer link tapped' });
    expect(before.activity.map((a) => a.id)).toContain('you-signup');
  });
});

describe('demoVisit', () => {
  test('resumes where the cookie says, and a foreign or purged token starts over', async ({
    db,
  }) => {
    const { offer: held } = await demoGuest();
    const visit = async (token: string) => {
      const event = fakeEvent();
      event.cookies.set(DEMO_OFFER_COOKIE, token, { path: '/' });
      const { visitor } = await demoVisit(event.cookies);
      return {
        step: resumeStep(demoProgress(visitor)),
        kept: event.cookieJar.has(DEMO_OFFER_COOKIE),
      };
    };

    expect(await visit(held.token)).toEqual({ step: 'welcome', kept: true });
    await db.update(offer).set({ redeemedAt: new Date() }).where(eq(offer.id, held.id));
    expect(await visit(held.token)).toEqual({ step: 'dashboard', kept: true });

    // A real guest's link pasted into the cookie must not become a demo visitor.
    const real = await makeRestaurant();
    const realGuest = await makeCustomer(real);
    const foreign = await makeOffer(realGuest, await makeCampaign(real));
    expect(await visit(foreign.token)).toEqual({ step: 'join', kept: false });

    const { offer: stale } = await demoGuest(8);
    expect(await visit(stale.token)).toEqual({ step: 'join', kept: false });
  });
});

test('the welcome stays the one that was sent after a gift is picked', async ({ db, email }) => {
  const r = await ensureDemoRestaurant();
  const context = { origin: 'https://regulars.example', clientAddress: '203.0.113.9' };
  const joined = await enroll(
    r,
    {
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '+16175550100',
      birthdayMonth: null,
      birthdayDay: null,
      via: '',
      ref: '',
    },
    context,
  );
  const token = 'token' in joined ? joined.token! : '';
  const [held] = await db.select().from(offer).where(eq(offer.token, token));
  const [, second] = await giftsOf(held.id);
  await db.update(offer).set({ chosenItemId: second.id }).where(eq(offer.id, held.id));

  const shown = await demoMessages(r, await demoVisitor(r.id, token), context.origin);

  const sent = email.sendEmail.mock.calls[0][0];
  expect(shown.welcome.email).toMatchObject({ subject: sent.subject, html: sent.html });
});

describe('purgeDemo', () => {
  test('deletes only demo guests past the week, with their offers', async ({ db }) => {
    const { guest: old } = await demoGuest(8);
    const { guest: recent } = await demoGuest(6);
    const real = await makeRestaurant();
    const regular = await makeCustomer(real, { createdAt: new Date(Date.now() - 400 * DAY_MS) });
    await db.insert(demoLead).values({ name: 'Dana', email: 'dana@restaurant.test' });

    expect(await purgeDemo(new Date())).toEqual({ guests: 1 });

    const left = (await db.select({ id: customer.id }).from(customer)).map((c) => c.id);
    expect(left.sort()).toEqual([recent.id, regular.id].sort());
    expect(await db.select().from(offer).where(eq(offer.customerId, old.id))).toEqual([]);
    expect(await db.select().from(demoLead)).toHaveLength(1);
  });
});

describe('captureLead', () => {
  const lead = { name: 'Dana Marsh', email: 'Dana@Restaurant.test', phone: '617 555 0100' };

  test('stores the lead and tells the notify list once', async ({ db, email }) => {
    expect(await captureLead(lead, '203.0.113.5')).toBe('saved');
    expect(await captureLead(lead, '203.0.113.6')).toBe('saved');

    const [row] = await db.select().from(demoLead);
    expect(row).toMatchObject({ email: 'dana@restaurant.test', phone: '+16175550100' });
    expect(row.notifiedAt).not.toBeNull();
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(email.sendEmail.mock.calls[0][0]).toMatchObject({
      to: ['team@example.com'],
      replyTo: 'dana@restaurant.test',
    });
  });

  test('fills in a phone given on a second ask, never replacing one, and alerts nobody again', async ({
    db,
    email,
  }) => {
    const ask = (phone: string) => captureLead({ ...lead, phone }, '203.0.113.5');
    const phone = async () => (await db.select().from(demoLead)).map((row) => row.phone);

    await ask('');
    expect(await phone()).toEqual([null]);
    expect(await ask('617 555 0142')).toBe('saved');
    expect(await phone()).toEqual(['+16175550142']);
    await ask('617 555 0199');
    await ask('');
    expect(await phone()).toEqual(['+16175550142']);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('caps one address of origin at five an hour', async ({ db }) => {
    for (let i = 0; i < 5; i++) {
      expect(await captureLead({ ...lead, email: `l${i}@x.test` }, '198.51.100.7')).toBe('saved');
    }
    expect(await captureLead(lead, '198.51.100.7')).toBe('limited');
    expect(await db.select().from(demoLead)).toHaveLength(5);
  });
});
