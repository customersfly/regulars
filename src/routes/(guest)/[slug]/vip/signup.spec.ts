import { eq } from 'drizzle-orm';
import { describe, expect, onTestFinished, vi } from 'vitest';
import { customer, demoLead, offer, offerItem, offerTemplate } from '#lib/server/db/schema.js';
import { setPartnerRetired } from '#lib/server/partners.js';
import { findRow, messagesFor, type TestDb } from '../../../../tests/support/db';
import { testEnv } from '../../../../tests/support/env';
import { sentTo } from '../../../../tests/support/providers';
import { rateLimitCounts } from '../../../../tests/support/rate-limit';
import { CLIENT_IP } from '../../../../tests/support/requests';
import {
  makeCustomer,
  makeOffer,
  makePartner,
  makeSignupRestaurant
} from '../../../../tests/support/seed';
import {
  guestByEmail,
  loadSignup,
  SIGNUP_PHONE as PHONE,
  signUpAs
} from '../../../../tests/support/signup';
import { test as base } from '../../../../tests/support/test';

// The public signup form and everything `enrollment.ts` does behind it: who the
// guest is, what a resubmission may change, who gets the credit and what is
// sent. An unauthenticated POST keyed on an address anyone might know, so most
// of this is about what it must not do to a guest already on the list. See
// docs/decisions.md, "Re-subscribing needs proof of inbox ownership".

const GUEST = { name: 'Nadia', email: 'guest@example.test', phone: PHONE };
const signUp = signUpAs(GUEST);
const guest = () => guestByEmail(GUEST.email);

const OPTED_OUT = new Date('2026-07-01T12:00:00Z');
const BIRTHDAY = { birthdayMonth: 3, birthdayDay: 14 };

type Venue = Awaited<ReturnType<typeof makeSignupRestaurant>>;

/** `venue` is a real (non-demo) restaurant with its welcome campaign, on email alone. */
const test = base.extend<{ venue: Venue }>({
  venue: async ({ db: _db }, use) => {
    await use(await makeSignupRestaurant());
  }
});

const offersOf = (db: TestDb, customerId: string) =>
  db.select().from(offer).where(eq(offer.customerId, customerId));

const guestsOf = (db: TestDb, restaurantId: string) =>
  db.select().from(customer).where(eq(customer.restaurantId, restaurantId));

describe('the signup form', () => {
  test.for([
    ['a blank name', { name: ' ' }, 'name'],
    ['an address that is not one', { email: 'nope' }, 'email'],
    ['a number that cannot be dialled', { phone: '555' }, 'phone'],
    ['a day the month does not have', { birthdayMonth: '2', birthdayDay: '30' }, 'birthday'],
    ['half a birthday', { birthdayMonth: '3' }, 'birthday'],
    ['no consent', { consent: '' }, 'consent']
  ] as const)(
    'refuses %s, naming the field and keeping what was typed',
    async ([, over, field], { venue }) => {
      const typed = { email: GUEST.email, ...over };

      expect(await signUp(venue.rest.slug, over)).toMatchObject({
        kind: 'fail',
        status: 400,
        data: { field, values: { email: typed.email } }
      });
      expect(await sentTo()).toEqual([]);
    }
  );

  test('stores a new guest as one row: the address lowercased, the number E.164', async ({
    db,
    venue
  }) => {
    await signUp(venue.rest.slug, {
      email: ' Guest@Example.TEST ',
      phone: '(212) 555-0123',
      birthdayMonth: '3',
      birthdayDay: '14'
    });

    expect(await guestsOf(db, venue.rest.id)).toMatchObject([
      { email: GUEST.email, phone: PHONE, ...BIRTHDAY }
    ]);
  });

  test('mails a new guest their welcome, and never shows a real restaurant’s token', async ({
    db,
    email
  }) => {
    // The token is the in-store door's credential; the message is the only hand-over.
    const { rest } = await makeSignupRestaurant({}, {}, [
      { orderingUrl: 'https://order.example/items/tiramisu' }
    ]);

    const outcome = await signUp(rest.slug);

    expect(outcome).toMatchObject({ kind: 'data', data: { status: 'new', emailSent: true } });
    expect(outcome.kind === 'data' && 'token' in (outcome.data as object)).toBe(false);
    const [issued] = await offersOf(db, (await guest()).id);
    // The template's own link is snapshotted onto the gift it issues.
    const [gift] = await db.select().from(offerItem).where(eq(offerItem.offerId, issued.id));
    expect(gift.orderingUrl).toBe('https://order.example/items/tiramisu');
    expect(await sentTo()).toEqual([GUEST.email]);
    expect(email.sendEmail.mock.calls[0][1].html).toContain(`/go/${issued.token}`);
  });

  test('refuses once the inbox has been mailed its hour’s worth', async ({ venue }) => {
    for (let i = 0; i < 5; i++) await signUp(venue.rest.slug);

    expect(await signUp(venue.rest.slug)).toMatchObject({ kind: 'fail', status: 429 });
    expect(await sentTo()).toHaveLength(5);
  });

  test('is a server error for a restaurant with no welcome to give', async ({ db, venue }) => {
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.restaurantId, venue.rest.id));

    expect(await signUp(venue.rest.slug)).toMatchObject({ kind: 'error', status: 500 });
    expect(await guest()).toBeUndefined();
  });
});

describe('the demo’s signup', () => {
  test('hands a new demo guest their token', async ({ db: _db }) => {
    const { rest } = await makeSignupRestaurant({ isDemo: true });

    expect(await signUp(rest.slug)).toMatchObject({
      kind: 'data',
      data: { status: 'new', token: expect.any(String) }
    });
  });

  test('never matches on the number, so a returning prospect mails their own inbox', async ({
    db
  }) => {
    // Regression d26d2ec1: the demo's list is shared by every prospect.
    const { rest } = await makeSignupRestaurant({ isDemo: true });
    const earlier = await makeCustomer(rest.id, { email: 'first@example.test', phone: PHONE });

    const outcome = await signUp(rest.slug, { email: 'second@example.test' });

    expect(outcome).toMatchObject({ kind: 'data', data: { status: 'new' } });
    expect(await sentTo()).toEqual(['second@example.test']);
    // The earlier run's row made way for the unique index.
    expect((await guestsOf(db, rest.id)).map((c) => c.email)).toEqual(['second@example.test']);
    expect(await findRow(customer, earlier.id)).toBeUndefined();
  });

  test('starts a number over only for a signup that goes through', async ({ db: _db }) => {
    // Regression d26d2ec1: a refused request must not delete another prospect's row.
    const { rest } = await makeSignupRestaurant({ isDemo: true });
    for (let i = 0; i < 10; i++) {
      await signUp(rest.slug, { email: `visitor${i}@example.test`, phone: `+1212555020${i}` });
    }
    const earlier = await makeCustomer(rest.id, { email: 'first@example.test', phone: PHONE });

    expect(await signUp(rest.slug, { email: 'second@example.test' })).toMatchObject({
      kind: 'fail',
      status: 429
    });
    expect(await findRow(customer, earlier.id)).toMatchObject({ phone: PHONE });
  });
});

describe('an address that unsubscribed, signing up again', () => {
  // Regression b98cef8a: the form used to clear the opt-out and re-date the birthday.
  const optedOut = (restaurantId: string) =>
    makeCustomer(restaurantId, {
      email: GUEST.email,
      name: 'Nadia',
      emailOptedOutAt: OPTED_OUT,
      ...BIRTHDAY
    });

  test('changes nothing about the guest and issues no offer', async ({ db, venue }) => {
    const cust = await optedOut(venue.rest.id);

    await signUp(venue.rest.slug, { name: 'Attacker', birthdayMonth: '12', birthdayDay: '25' });

    expect(await findRow(customer, cust.id)).toMatchObject({
      name: 'Nadia',
      ...BIRTHDAY,
      emailOptedOutAt: OPTED_OUT,
      emailConsentAt: cust.emailConsentAt
    });
    expect(await offersOf(db, cust.id)).toEqual([]);
  });

  test('sends one confirmation, linking to /resubscribe with the guest’s own token', async ({
    venue,
    email
  }) => {
    const cust = await optedOut(venue.rest.id);

    expect(await signUp(venue.rest.slug)).toMatchObject({
      kind: 'data',
      data: { status: 'confirm', emailSent: true }
    });

    expect(await sentTo()).toEqual([GUEST.email]);
    const [, message] = email.sendEmail.mock.calls[0];
    const link = `https://test.local/resubscribe?token=${cust.unsubscribeToken}`;
    expect(message.html).toContain(link);
    expect(message.text).toContain(link);
    // The confirmation, not the welcome offer.
    expect(message.html).not.toContain('/go/');
  });

  test('sends nothing for a paused restaurant, and does not say a link is in the inbox', async ({
    db: _db
  }) => {
    const { rest } = await makeSignupRestaurant({ pausedAt: new Date() });
    await optedOut(rest.id);

    expect(await signUp(rest.slug)).toMatchObject({
      kind: 'data',
      data: { status: 'confirm', emailSent: false }
    });
    expect(await sentTo()).toEqual([]);
  });

  test('says the confirmation was not sent when the send fails', async ({ venue, email }) => {
    await optedOut(venue.rest.id);
    email.sendEmail.mockResolvedValueOnce({ ok: false, error: 'Resend is down' });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());

    expect(await signUp(venue.rest.slug)).toMatchObject({
      kind: 'data',
      data: { status: 'confirm', emailSent: false }
    });
  });
});

describe('a signup whose number is already on file', () => {
  test('is the existing guest: nothing written, the gift re-sent to the address on file', async ({
    db,
    venue,
    email
  }) => {
    // The welcome goes to the inbox on file, never the one typed; the number
    // matches as dialled, not as typed.
    const cust = await makeCustomer(venue.rest.id, {
      email: 'first@example.test',
      name: 'Nadia',
      phone: PHONE,
      ...BIRTHDAY
    });
    const held = await makeOffer({
      restaurantId: venue.rest.id,
      customerId: cust.id,
      campaignId: venue.welcome.id
    });

    const outcome = await signUp(venue.rest.slug, {
      email: 'second@example.test',
      name: 'Somebody Else',
      phone: '212-555-0123',
      birthdayMonth: '12',
      birthdayDay: '25'
    });

    expect(outcome).toMatchObject({ kind: 'data', data: { status: 'resent', emailSent: true } });
    expect(await guestsOf(db, venue.rest.id)).toMatchObject([
      { id: cust.id, name: 'Nadia', email: 'first@example.test', ...BIRTHDAY }
    ]);
    expect(await offersOf(db, cust.id)).toHaveLength(1);
    expect(await sentTo()).toEqual(['first@example.test']);
    expect(email.sendEmail.mock.calls[0][1].html).toContain(`/go/${held.token}`);
  });

  test('lets one person join two restaurants on one number', async ({ venue }) => {
    const other = await makeSignupRestaurant();
    await makeCustomer(other.rest.id, { email: 'first@example.test', phone: PHONE });

    expect(await signUp(venue.rest.slug, { email: 'second@example.test' })).toMatchObject({
      kind: 'data',
      data: { status: 'new' }
    });
  });

  test('defers to the address when both match different guests', async ({ venue }) => {
    // Only reachable from rows written before the number was unique.
    const byEmail = await makeCustomer(venue.rest.id, { email: GUEST.email, name: 'Mail' });
    await makeCustomer(venue.rest.id, { email: 'other@example.test', phone: PHONE, name: 'Phone' });

    await signUp(venue.rest.slug, { name: 'Renamed' });

    expect((await findRow(customer, byEmail.id)).name).toBe('Renamed');
    expect(await sentTo()).toEqual([GUEST.email]);
  });
});

describe('a subscribed address signing up again', () => {
  test('never re-dates a birthday already on record', async ({ venue }) => {
    // Regression b98cef8a: a movable birthday is a repeatable birthday offer.
    const cust = await makeCustomer(venue.rest.id, { email: GUEST.email, ...BIRTHDAY });

    await signUp(venue.rest.slug, { birthdayMonth: '12', birthdayDay: '25' });

    expect(await findRow(customer, cust.id)).toMatchObject(BIRTHDAY);
  });

  test('fills a birthday the guest never gave', async ({ venue }) => {
    const cust = await makeCustomer(venue.rest.id, { email: GUEST.email });

    await signUp(venue.rest.slug, { birthdayMonth: '12', birthdayDay: '25' });

    expect(await findRow(customer, cust.id)).toMatchObject({ birthdayMonth: 12, birthdayDay: 25 });
  });

  test('refreshes the name and consent, clears the SMS cache and sends the welcome', async ({
    venue
  }) => {
    // smsOptedOutAt is a cache of Twilio's block list, so clearing it is safe;
    // emailOptedOutAt is not.
    const cust = await makeCustomer(venue.rest.id, {
      email: GUEST.email,
      smsOptedOutAt: new Date('2026-06-01T00:00:00Z')
    });

    const outcome = await signUp(venue.rest.slug, { name: 'Nadia Renamed' });

    expect(outcome).toMatchObject({ kind: 'data', data: { status: 'new' } });
    expect(await findRow(customer, cust.id)).toMatchObject({
      name: 'Nadia Renamed',
      smsOptedOutAt: null,
      smsConsentAt: expect.any(Date)
    });
    expect(await sentTo()).toEqual([GUEST.email]);
  });

  test('re-sends an offer already used, adopting it, under the same rules', async ({
    db,
    venue,
    email
  }) => {
    // Regression e678c0b7: the second update branch, a guest whose offer is already clicked.
    const cust = await makeCustomer(venue.rest.id, {
      email: GUEST.email,
      smsOptedOutAt: new Date('2026-06-01T00:00:00Z'),
      ...BIRTHDAY
    });
    const held = await makeOffer(
      { restaurantId: venue.rest.id, customerId: cust.id, campaignId: venue.welcome.id },
      { clickedAt: new Date('2026-07-02T00:00:00Z') }
    );

    const outcome = await signUp(venue.rest.slug, {
      name: 'Nadia Renamed',
      birthdayMonth: '12',
      birthdayDay: '25'
    });

    expect(outcome).toMatchObject({ kind: 'data', data: { status: 'resent', emailSent: true } });
    expect(await findRow(customer, cust.id)).toMatchObject({
      name: 'Nadia Renamed',
      smsOptedOutAt: null,
      ...BIRTHDAY
    });
    expect(await offersOf(db, cust.id)).toHaveLength(1);
    expect(email.sendEmail.mock.calls[0][1].html).toContain(`/go/${held.token}`);
  });

  test('never replaces the phone, which is a messaging destination', async ({ venue }) => {
    const cust = await makeCustomer(venue.rest.id, { email: GUEST.email });

    await signUp(venue.rest.slug, { phone: '+13105559999' });

    expect((await findRow(customer, cust.id)).phone).toBe(cust.phone);
  });
});

describe('the welcome text', () => {
  // A real (non-demo) restaurant whose welcome campaign texts.
  const texting = (over: Parameters<typeof makeSignupRestaurant>[0] = {}) =>
    makeSignupRestaurant(over, { channels: 'both' });

  test('sends one offer on both channels, a ledger row each, to the number as E.164', async ({
    sms
  }) => {
    const { rest } = await texting();

    const outcome = await signUp(rest.slug, { phone: '(212) 555-0123' });

    expect(outcome).toMatchObject({ kind: 'data', data: { emailSent: true, smsSent: true } });
    expect(sms.sendSms.mock.calls.map((call) => call[0])).toEqual([PHONE]);
    const rows = await messagesFor({ restaurantId: rest.id });
    expect(rows.map((r) => `${r.channel}:${r.status}`).sort()).toEqual(['email:sent', 'sms:sent']);
    expect(new Set(rows.map((r) => r.offerId)).size).toBe(1);
  });

  test('sends the text and no email when the welcome is on text alone', async ({ email, sms }) => {
    // 'sms' is a legal `channels` value, so email is gated on the column too.
    const { rest } = await makeSignupRestaurant({}, { channels: 'sms' });

    await signUp(rest.slug);

    expect(sms.sendSms).toHaveBeenCalledTimes(1);
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect((await messagesFor({ restaurantId: rest.id })).map((r) => r.channel)).toEqual(['sms']);
  });

  test('does not text when the campaign is on email alone', async ({ venue, sms }) => {
    await signUp(venue.rest.slug);

    expect(sms.sendSms).not.toHaveBeenCalled();
    expect((await messagesFor({ restaurantId: venue.rest.id })).map((r) => r.channel)).toEqual([
      'email'
    ]);
  });

  test('never texts the number on file for an address already on the list', async ({ sms }) => {
    // The form proves nothing about who submitted it; a text would hand the
    // offer code to whoever posted it.
    const { rest } = await texting();
    await makeCustomer(rest.id, { email: GUEST.email, phone: PHONE, smsConsentAt: new Date() });

    await signUp(rest.slug);

    expect(sms.sendSms).not.toHaveBeenCalled();
    expect(await sentTo()).toEqual([GUEST.email]);
  });

  test('sends nothing at all for a paused restaurant', async ({ sms }) => {
    const { rest } = await texting({ pausedAt: new Date() });

    await signUp(rest.slug);

    expect(sms.sendSms).not.toHaveBeenCalled();
    expect(await sentTo()).toEqual([]);
  });

  test('skips the text, but not the email, when Twilio is not configured', async ({ sms }) => {
    // Preview deployments have no Twilio secrets.
    const { rest } = await texting();
    sms.isSmsConfigured.mockReturnValue(false);

    const outcome = await signUp(rest.slug);

    expect(outcome).toMatchObject({ kind: 'data', data: { emailSent: true, smsSent: false } });
    expect(sms.sendSms).not.toHaveBeenCalled();
    expect(await sentTo()).toEqual([GUEST.email]);
  });

  test('refunds the spend tokens when Twilio throttles, and keeps the abuse charges', async ({
    sms
  }) => {
    // Regression 9f27fc36: a 20429 billed nothing, so the spend ceilings get
    // their tokens back; the abuse caps meter requests and stay charged.
    const { rest } = await texting();
    sms.sendSms.mockResolvedValue({
      ok: false,
      error: 'Too many requests',
      code: 20429,
      rateLimited: true
    });

    await signUp(rest.slug);

    const [text] = (await messagesFor({ restaurantId: rest.id })).filter(
      (r) => r.channel === 'sms'
    );
    expect(text).toMatchObject({ status: 'failed', error: expect.stringContaining('20429') });
    const charged = await rateLimitCounts('sms:');
    expect(charged.get(`sms:rest:${rest.id}`)).toBe(0);
    expect(charged.get('sms:global')).toBe(0);
    expect(charged.get(`sms:phone:${PHONE}`)).toBe(1);
    expect(charged.get(`sms:ip:${CLIENT_IP}`)).toBe(1);
  });
});

describe('a partner code on the signup link', () => {
  test('reaches the page only as a key naming one of this restaurant’s partners', async ({
    venue
  }) => {
    const other = await makeSignupRestaurant();
    await makePartner(venue.rest.id, { key: 'barber' });
    await makePartner(other.rest.id, { key: 'gym' });

    expect((await loadSignup(venue.rest.slug, '?via=BARBER')).via).toBe('barber');
    // Another restaurant's key, a mistyped one and none at all look alike.
    for (const query of ['?via=gym', '?via=nonsense', '']) {
      expect((await loadSignup(venue.rest.slug, query)).via, query).toBeNull();
    }
  });

  test('credits a new guest to the partner whose code they scanned', async ({ venue }) => {
    const barber = await makePartner(venue.rest.id, { key: 'barber' });

    await signUp(venue.rest.slug, { via: 'barber' });

    expect((await guest()).partnerId).toBe(barber.id);
  });

  test('credits a retired partner, whose sign may still be in the window', async ({ venue }) => {
    const barber = await makePartner(venue.rest.id, { key: 'barber' });
    await setPartnerRetired(venue.rest.id, 'barber', true);

    await signUp(venue.rest.slug, { via: 'barber' });

    expect((await guest()).partnerId).toBe(barber.id);
  });

  test('still signs up a guest whose code or link names nobody, as direct', async ({ venue }) => {
    // A printed code must never turn a guest away.
    const other = await makeSignupRestaurant();
    const stranger = await makeCustomer(other.rest.id);

    const outcome = await signUp(venue.rest.slug, { via: 'mistyped', ref: stranger.referralCode });

    expect(outcome).toMatchObject({ kind: 'data', data: { status: 'new' } });
    expect(await guest()).toMatchObject({ partnerId: null, referredByCustomerId: null });
  });
});

describe('a friend’s link on the signup page', () => {
  test('greets the friend by their referrer’s first name, and nothing more of them', async ({
    venue
  }) => {
    const rita = await makeCustomer(venue.rest.id, { name: 'Rita Referrer' });

    const data = await loadSignup(venue.rest.slug, `?ref=${rita.referralCode}`);

    expect(data).toMatchObject({ ref: rita.referralCode, invitedBy: 'Rita' });
    expect(JSON.stringify(data)).not.toContain(rita.id);
    expect(JSON.stringify(data)).not.toContain('Referrer');
  });

  test('hands the page nothing for a code from another restaurant, or none', async ({ venue }) => {
    const other = await makeSignupRestaurant();
    const stranger = await makeCustomer(other.rest.id);

    for (const query of [`?ref=${stranger.referralCode}`, '?ref=nonsense', '']) {
      expect(await loadSignup(venue.rest.slug, query), query).toMatchObject({
        ref: null,
        invitedBy: null
      });
    }
  });

  test('credits a new guest to the friend whose link they opened', async ({ venue }) => {
    const rita = await makeCustomer(venue.rest.id);

    await signUp(venue.rest.slug, { ref: rita.referralCode });

    expect(await guest()).toMatchObject({ referredByCustomerId: rita.id, partnerId: null });
  });

  test('beats a partner code on the same link, so the friend stays a direct guest', async ({
    venue
  }) => {
    const rita = await makeCustomer(venue.rest.id);
    await makePartner(venue.rest.id, { key: 'barber' });

    await signUp(venue.rest.slug, { ref: rita.referralCode, via: 'barber' });

    expect(await guest()).toMatchObject({ referredByCustomerId: rita.id, partnerId: null });
  });
});

describe('the credit a signup carries', () => {
  test('is written on insert only: a guest already on the list is nobody’s', async ({ venue }) => {
    const rita = await makeCustomer(venue.rest.id);
    await makePartner(venue.rest.id, { key: 'barber' });
    await makeCustomer(venue.rest.id, { email: GUEST.email });

    await signUp(venue.rest.slug, { ref: rita.referralCode, via: 'barber' });
    // The referrer signing up again through their own link is no referral either.
    await signUpAs({ ...GUEST, email: rita.email })(venue.rest.slug, { ref: rita.referralCode });

    expect(await guest()).toMatchObject({ partnerId: null, referredByCustomerId: null });
    expect((await findRow(customer, rita.id)).referredByCustomerId).toBeNull();
  });

  test('goes to nobody on the demo, which runs no partners and no referrals', async ({
    db: _db
  }) => {
    const { rest } = await makeSignupRestaurant({ isDemo: true });
    await makePartner(rest.id, { key: 'barber' });
    const rita = await makeCustomer(rest.id);

    expect(await loadSignup(rest.slug, `?via=barber&ref=${rita.referralCode}`)).toMatchObject({
      via: null,
      ref: null
    });
    await signUp(rest.slug, { via: 'barber', ref: rita.referralCode });
    expect(await guest()).toMatchObject({ partnerId: null, referredByCustomerId: null });
  });
});

describe('demo lead capture', () => {
  // Sales leads off the demo signup: one row per email, insert-only, the phone
  // E.164, the notification keyed on `notifiedAt`.
  const LEAD = { name: 'Dana', email: 'dana@restaurant.test', phone: '(212) 555-2368' };
  const E164 = '+12125552368';
  const signUpLead = signUpAs(LEAD);

  const demo = async () => (await makeSignupRestaurant({ isDemo: true })).rest;

  /** Every send to the notify list from `.env.test`. */
  const notifications = (email: { sendEmail: { mock: { calls: unknown[][] } } }) =>
    email.sendEmail.mock.calls
      .filter((call) => String(call[0]).includes(testEnv.LEAD_NOTIFY_EMAIL))
      .map((call) => call[1] as { text: string; html: string });

  test('stores a new lead with its number E.164, and notifies it dialable', async ({
    db,
    email
  }) => {
    await signUpLead((await demo()).slug, { lead: 'on' });

    expect(await db.select().from(demoLead)).toMatchObject([
      { name: 'Dana', phone: E164, notifiedAt: expect.any(Date) }
    ]);
    const [sent, ...more] = notifications(email);
    expect(more).toEqual([]);
    expect(sent.text).toContain(`Phone: ${E164}`);
    expect(sent.html).toContain(`tel:${E164}`);
  });

  test('never backfills a phone onto a lead already notified, nor mails the team again', async ({
    db,
    email
  }) => {
    const rest = await demo();
    await db.insert(demoLead).values({ name: 'Dana', email: LEAD.email, notifiedAt: new Date() });

    await signUpLead(rest.slug, { lead: 'on' });

    expect(await db.select().from(demoLead)).toMatchObject([{ phone: null }]);
    expect(notifications(email)).toEqual([]);
  });

  test('retries a failed notification from the stored row, not the form', async ({ db, email }) => {
    const rest = await demo();
    await db.insert(demoLead).values({ name: 'Dana', email: LEAD.email });

    await signUpLead(rest.slug, { lead: 'on' });

    const [sent] = notifications(email);
    expect(sent.text).not.toContain('Phone');
    expect(await db.select().from(demoLead)).toMatchObject([
      { phone: null, notifiedAt: expect.any(Date) }
    ]);
  });

  test('captures nothing without the tick, or on a real restaurant', async ({ db, venue }) => {
    // A real restaurant's page never renders the box.
    await signUpLead((await demo()).slug);
    await signUpLead(venue.rest.slug, { lead: 'on' });

    expect(await db.select().from(demoLead)).toEqual([]);
  });
});
