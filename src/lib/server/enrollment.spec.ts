import { eq, sql } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { resubscribePath } from '#lib/guest-links.js';
import { DAY_MS } from '#lib/wall-clock.js';
import {
  makeCampaign,
  makeCustomer,
  makeRestaurant,
  makeTemplate,
} from '../../tests/support/rows.ts';
import { setEnv } from '../../tests/support/env.ts';
import { emailsTo } from '../../tests/support/providers.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { customer, message, offer, partner, rateLimit, type Restaurant } from './db/schema.ts';
import { enroll, WELCOME_TEXTS_PER_DAY, type SignupInput } from './enrollment.ts';
import { giftsOf } from './offers.ts';

const CONTEXT = { origin: 'https://regulars.example', clientAddress: '203.0.113.9' };

async function scene(values: Partial<Restaurant> = {}) {
  const r = await makeRestaurant(values);
  const welcome = await makeCampaign(r, { channels: 'both' });
  await makeTemplate(r, { campaignId: welcome.id, position: 0, description: 'A free starter' });
  return { r, welcome };
}

const input = (values: Partial<SignupInput> = {}): SignupInput => ({
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  phone: '+16175550100',
  birthdayMonth: null,
  birthdayDay: null,
  via: '',
  ref: '',
  ...values,
});

const guestsOf = (r: { id: string }) =>
  db().select().from(customer).where(eq(customer.restaurantId, r.id));
const offersOf = (guest: { id: string }) =>
  db().select().from(offer).where(eq(offer.customerId, guest.id));

describe('matching a signup', () => {
  test('a new guest joins with consent on both channels and is welcomed by email and text', async ({
    email,
    sms,
  }) => {
    const { r } = await scene();

    const outcome = await enroll(r, input({ birthdayMonth: 2, birthdayDay: 29 }), CONTEXT);

    expect(outcome).toEqual({ status: 'new', token: null, emailSent: true, smsSent: true });
    const [guest] = await guestsOf(r);
    expect(guest).toMatchObject({ phone: '+16175550100', birthdayMonth: 2, birthdayDay: 29 });
    expect(guest.smsConsentAt).not.toBeNull();
    expect(email.sendEmail).toHaveBeenCalledOnce();
    expect(sms.sendSms.mock.calls[0][0]).toBe('+16175550100');
    const rows = await db().select().from(message).where(eq(message.customerId, guest.id));
    expect(rows.map((m) => [m.kind, m.channel, m.status]).sort()).toEqual([
      ['welcome', 'email', 'sent'],
      ['welcome', 'sms', 'sent'],
    ]);
  });

  test('an address on file refreshes name and consent, keeps phone and birthday, and is not texted', async ({
    sms,
  }) => {
    const { r } = await scene();
    const before = await makeCustomer(r, {
      email: 'ada@example.com',
      phone: '+16175550199',
      name: 'Ada',
      birthdayMonth: 3,
      birthdayDay: 4,
      smsOptedOutAt: new Date(),
      emailConsentAt: new Date('2026-01-01'),
    });

    const outcome = await enroll(r, input({ birthdayMonth: 5, birthdayDay: 6 }), CONTEXT);

    expect(outcome).toMatchObject({ status: 'resent', emailSent: true, smsSent: false });
    const [after] = await guestsOf(r);
    expect(after).toMatchObject({
      id: before.id,
      name: 'Ada Lovelace',
      phone: '+16175550199',
      birthdayMonth: 3,
      birthdayDay: 4,
      smsOptedOutAt: null,
    });
    expect(after.emailConsentAt.getTime()).toBeGreaterThan(before.emailConsentAt.getTime());
    expect(sms.sendSms).not.toHaveBeenCalled();
  });

  test('an address on file with no birthday has the one typed filled in', async ({ db: _db }) => {
    const { r } = await scene();
    await makeCustomer(r, { email: 'ada@example.com' });
    await enroll(r, input({ birthdayMonth: 5, birthdayDay: 6 }), CONTEXT);
    expect((await guestsOf(r))[0]).toMatchObject({ birthdayMonth: 5, birthdayDay: 6 });
  });

  test('a number on file changes nothing and mails the address on file, never the one typed', async ({
    sms,
  }) => {
    const { r } = await scene();
    const before = await makeCustomer(r, { email: 'first@example.com', phone: '+16175550100' });

    const outcome = await enroll(r, input({ email: 'stranger@example.com' }), CONTEXT);

    expect(outcome).toMatchObject({ status: 'resent', emailSent: true });
    expect(await guestsOf(r)).toEqual([before]);
    expect(emailsTo('first@example.com')).toHaveLength(1);
    expect(emailsTo('stranger@example.com')).toHaveLength(0);
    expect(sms.sendSms).not.toHaveBeenCalled();
  });

  test('an unsubscribed address changes nothing and is mailed the way back', async ({ email }) => {
    const { r } = await scene();
    const before = await makeCustomer(r, {
      email: 'ada@example.com',
      emailOptedOutAt: new Date(),
    });

    expect(await enroll(r, input({ name: 'Someone Else' }), CONTEXT)).toEqual({
      status: 'confirm',
      emailSent: true,
    });
    expect(await guestsOf(r)).toEqual([before]);
    expect(await offersOf(before)).toHaveLength(0);
    expect(email.sendEmail.mock.calls[0][0].text).toContain(
      resubscribePath(before.unsubscribeToken),
    );
  });

  test('a paused restaurant records the guest, sends nothing, and says no link went out', async ({
    email,
    sms,
  }) => {
    const { r } = await scene({ pausedAt: new Date() });
    await makeCustomer(r, { email: 'gone@example.com', emailOptedOutAt: new Date() });

    expect(await enroll(r, input(), CONTEXT)).toMatchObject({
      status: 'new',
      emailSent: false,
      smsSent: false,
    });
    expect(
      await enroll(r, input({ email: 'gone@example.com', phone: '+16175550111' }), CONTEXT),
    ).toEqual({
      status: 'confirm',
      emailSent: false,
    });
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect(sms.sendSms).not.toHaveBeenCalled();
  });

  test('the demo never matches a number: it starts it over and hands back the token', async ({
    db: _db,
  }) => {
    const { r } = await scene({ isDemo: true });
    const earlier = await makeCustomer(r, { email: 'first@example.com', phone: '+16175550100' });
    const linkPartner = await db()
      .insert(partner)
      .values({ restaurantId: r.id, name: 'Gym', key: 'gym' })
      .returning();

    const outcome = await enroll(r, input({ via: linkPartner[0].key }), CONTEXT);

    const guests = await guestsOf(r);
    expect(guests.map((g) => g.email)).toEqual(['ada@example.com']);
    expect(guests[0]).toMatchObject({ partnerId: null, referredByCustomerId: null });
    expect(await offersOf(earlier)).toHaveLength(0);
    const [held] = await offersOf(guests[0]);
    expect(outcome).toMatchObject({ status: 'new', token: held.token });
  });

  test('joining the demo clears its guests past the week, and nobody else’s', async ({
    db: _db,
  }) => {
    const { r: demo } = await scene({ isDemo: true });
    const { r: real } = await scene();
    const ago = (days: number) => ({ createdAt: new Date(Date.now() - days * DAY_MS) });
    const expired = await makeCustomer(demo, ago(8));
    const recent = await makeCustomer(demo, ago(6));
    const regular = await makeCustomer(real, ago(400));

    await enroll(real, input(), CONTEXT);
    expect((await guestsOf(demo)).map((g) => g.id)).toContain(expired.id);

    await enroll(demo, input(), CONTEXT);
    const left = (await guestsOf(demo)).map((g) => g.id);
    expect(left).toHaveLength(2);
    expect(left).toContain(recent.id);
    expect((await guestsOf(real)).map((g) => g.id)).toContain(regular.id);
  });

  test('two submits at once make one guest', async ({ db: _db }) => {
    const { r } = await scene();
    const outcomes = await Promise.all([enroll(r, input(), CONTEXT), enroll(r, input(), CONTEXT)]);
    expect(outcomes.map((o) => o.status)).toContain('new');
    expect(await guestsOf(r)).toHaveLength(1);
  });

  test('a restaurant with no welcome gift to give takes no one', async ({ db: _db }) => {
    const r = await makeRestaurant();
    await makeCampaign(r);
    expect(await enroll(r, input(), CONTEXT)).toEqual({ status: 'unavailable' });
    expect(await guestsOf(r)).toHaveLength(0);
  });
});

describe('the welcome offer', () => {
  test('is adopted on a resubmission and topped up with new gifts while nothing is picked', async ({
    db: _db,
  }) => {
    const { r, welcome } = await scene();
    await enroll(r, input(), CONTEXT);
    await makeTemplate(r, { campaignId: welcome.id, position: 1, description: 'A free dessert' });

    await enroll(r, input(), CONTEXT);

    const [guest] = await guestsOf(r);
    const offers = await offersOf(guest);
    expect(offers).toHaveLength(1);
    expect((await giftsOf(offers[0].id)).map((g) => g.description)).toEqual([
      'A free starter',
      'A free dessert',
    ]);
  });

  test('once picked, is re-sent as the pick alone', async ({ email }) => {
    const { r, welcome } = await scene();
    await makeTemplate(r, { campaignId: welcome.id, position: 1, description: 'A free dessert' });
    await enroll(r, input(), CONTEXT);
    const [guest] = await guestsOf(r);
    const [held] = await offersOf(guest);
    const [, dessert] = await giftsOf(held.id);
    await db().update(offer).set({ chosenItemId: dessert.id }).where(eq(offer.id, held.id));
    await makeTemplate(r, { campaignId: welcome.id, position: 2, description: 'A drink' });

    await enroll(r, input(), CONTEXT);

    const resent = email.sendEmail.mock.calls[1][0].text;
    expect(resent).toContain('A free dessert');
    expect(resent).not.toContain('A free starter');
    expect(resent).not.toContain('A drink');
  });
});

describe('who a signup credits', () => {
  test('a friend’s link beats a partner code, and an unknown code credits nobody', async ({
    db: _db,
  }) => {
    const { r } = await scene();
    const other = await makeRestaurant();
    const friend = await makeCustomer(r);
    const stranger = await makeCustomer(other);
    const [gym] = await db()
      .insert(partner)
      .values({ restaurantId: r.id, name: 'Gym', key: 'gym', retiredAt: new Date() })
      .returning();

    await enroll(
      r,
      input({
        email: 'a@example.com',
        phone: '+16175550101',
        via: 'gym',
        ref: friend.referralCode.toUpperCase(),
      }),
      CONTEXT,
    );
    await enroll(r, input({ email: 'b@example.com', phone: '+16175550102', via: 'gym' }), CONTEXT);
    await enroll(
      r,
      input({
        email: 'c@example.com',
        phone: '+16175550103',
        via: 'nobody',
        ref: stranger.referralCode,
      }),
      CONTEXT,
    );

    const credit = Object.fromEntries(
      (await guestsOf(r)).map((g) => [g.email, [g.referredByCustomerId, g.partnerId]]),
    );
    expect(credit['a@example.com']).toEqual([friend.id, null]);
    expect(credit['b@example.com']).toEqual([null, gym.id]);
    expect(credit['c@example.com']).toEqual([null, null]);
  });

  test('is written on insert only: a guest already on the list is nobody’s', async ({
    db: _db,
  }) => {
    const { r } = await scene();
    const friend = await makeCustomer(r);
    const before = await makeCustomer(r, { email: 'ada@example.com' });

    await enroll(r, input({ ref: friend.referralCode }), CONTEXT);

    const [after] = await db().select().from(customer).where(eq(customer.id, before.id));
    expect(after.referredByCustomerId).toBeNull();
  });
});

test('send caps count the address on file, before anything is written', async ({ email }) => {
  const { r } = await scene();
  await makeCustomer(r, { email: 'first@example.com', phone: '+16175550100' });

  const outcomes = [];
  for (let n = 0; n < 6; n++) {
    outcomes.push(await enroll(r, input({ email: `typed-${n}@example.com` }), CONTEXT));
  }

  expect(outcomes.map((o) => o.status)).toEqual([...Array(5).fill('resent'), 'limited']);
  expect(email.sendEmail).toHaveBeenCalledTimes(5);
  expect(await guestsOf(r)).toHaveLength(1);
});

test('one address can have few numbers texted an hour: the rest join and get the email alone', async ({
  email,
  sms,
}) => {
  const { r } = await scene();

  const outcomes = [];
  for (let n = 0; n < 6; n++) {
    outcomes.push(
      await enroll(
        r,
        input({ email: `guest-${n}@example.com`, phone: `+1617555010${n}` }),
        CONTEXT,
      ),
    );
  }

  expect(outcomes.map((o) => o.status)).toEqual(Array(6).fill('new'));
  expect(email.sendEmail).toHaveBeenCalledTimes(6);
  expect(sms.sendSms).toHaveBeenCalledTimes(5);
  expect(outcomes.at(-1)).toMatchObject({ emailSent: true, smsSent: false });
});

describe('welcome texts', () => {
  test('go only to the countries this deployment texts, refused before anything is written', async ({
    db: _db,
  }) => {
    const { r } = await scene();
    expect(await enroll(r, input({ phone: '+442079460958' }), CONTEXT)).toEqual({
      status: 'untextable',
      message: 'We can only text US and Canadian numbers.',
    });
    expect(await guestsOf(r)).toEqual([]);

    setEnv({ SMS_COUNTRY_CODES: '1, 44' });
    expect(await enroll(r, input({ phone: '+442079460958' }), CONTEXT)).toMatchObject({
      status: 'new',
    });
  });

  test('reach one number five times a day at most, whatever the restaurant', async ({ sms }) => {
    const join = async (n: number) => {
      const { r } = await scene();
      const address = { ...CONTEXT, clientAddress: `198.51.100.${n}` };
      return enroll(r, input({ email: `guest-${n}@example.com` }), address);
    };
    for (let n = 0; n < 3; n++) await join(n);
    // The next hour: the hourly cap opens again, the day's does not.
    await db().execute(
      sql`update rate_limit set window_start = now() - interval '2 hours' where key like 'welcome-text:phone:%'`,
    );
    for (let n = 3; n < 6; n++) await join(n);
    expect(sms.sendSms).toHaveBeenCalledTimes(5);
  });

  test('from signups stop at their own daily budget, below the one every text shares', async ({
    email,
    sms,
  }) => {
    const { r } = await scene();
    await db().execute(
      sql`insert into rate_limit (key, window_start, count) values ('welcome-text:day', now(), ${WELCOME_TEXTS_PER_DAY})`,
    );
    expect(await enroll(r, input(), CONTEXT)).toMatchObject({ emailSent: true, smsSent: false });
    expect(sms.sendSms).not.toHaveBeenCalled();
    expect(email.sendEmail).toHaveBeenCalledOnce();
  });
});

test('the limits keep no address or number, and a capped client adds no row per address', async ({
  db: _db,
}) => {
  const { r } = await scene();
  await enroll(r, input(), CONTEXT);
  const keys = async () =>
    (await db().select({ key: rateLimit.key }).from(rateLimit)).map((row) => row.key).sort();
  expect((await keys()).join(' ')).not.toMatch(/ada@|6175550100/);

  await db().execute(sql`update rate_limit set count = 1000 where key like 'signup:%:ip:%'`);
  const before = await keys();
  expect(await enroll(r, input({ email: 'someone-else@example.com' }), CONTEXT)).toEqual({
    status: 'limited',
  });
  expect(await keys()).toEqual(before);
});
