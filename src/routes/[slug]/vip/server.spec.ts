import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { emailSpy, resetProviders, sentTo } from '../../../tests/support/providers';
import { makeCustomer, makeOffer, makeRestaurant, makeWelcome } from '../../../tests/support/seed';
import { customer, offer, offerItem, offerTemplate } from '$lib/server/db/schema';
import { actions } from './+page.server';

// What a public, unauthenticated signup POST may do to a guest who already
// exists. See docs/decisions.md, "Re-subscribing needs proof of inbox ownership".

const OPTED_OUT = new Date('2026-07-01T12:00:00Z');
const BIRTHDAY = { birthdayMonth: 3, birthdayDay: 14 };
// Outside the +1212555{1000..9999} range `makeCustomer` mints from.
const PHONE = '+12125550123';

/** A real (non-demo) restaurant with its welcome campaign. */
async function restaurantWith(over: Parameters<typeof makeRestaurant>[0] = {}) {
  const rest = await makeRestaurant(over);
  const { campaign: welcome, template, templates } = await makeWelcome(rest.id);
  return { rest, welcome, template, templates };
}

/** A signup submission; defaults to a valid, consented form. */
function signUp(slug: string, over: Record<string, string> = {}, opts: { consent?: boolean } = {}) {
  const form = new FormData();
  form.set('name', 'Nadia');
  form.set('email', 'guest@example.test');
  form.set('phone', PHONE);
  if (opts.consent !== false) form.set('consent', 'on');
  for (const [key, value] of Object.entries(over)) form.set(key, value);

  return actions.default({
    params: { slug },
    url: new URL(`https://test.local/${slug}/vip`),
    request: { formData: async () => form },
    getClientAddress: () => '203.0.113.7',
    cookies: { set: () => {}, get: () => undefined }
  } as unknown as Parameters<(typeof actions)['default']>[0]);
}

async function row(customerId: string) {
  const db = await testDb();
  const [found] = await db.select().from(customer).where(eq(customer.id, customerId));
  return found;
}

async function offerCount(customerId: string) {
  const db = await testDb();
  return (await db.select().from(offer).where(eq(offer.customerId, customerId))).length;
}

describe('a re-submission for an address that unsubscribed', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  /** An opted-out guest of a restaurant, ready to be re-submitted. */
  async function optedOutGuest(over: Parameters<typeof makeRestaurant>[0] = {}) {
    const { rest } = await restaurantWith(over);
    const cust = await makeCustomer(rest.id, {
      email: 'guest@example.test',
      name: 'Nadia',
      emailOptedOutAt: OPTED_OUT,
      ...BIRTHDAY
    });
    return { rest, cust };
  }

  it('does not put them back on the list', async () => {
    const { rest, cust } = await optedOutGuest();
    await signUp(rest.slug);
    expect((await row(cust.id)).emailOptedOutAt).toEqual(OPTED_OUT);
  });

  it('sends one confirmation and nothing else', async () => {
    const { rest } = await optedOutGuest();
    expect(await signUp(rest.slug)).toEqual({ status: 'confirm' });

    const { sendEmail } = await emailSpy();
    expect(await sentTo()).toEqual(['guest@example.test']);
    // The confirmation, not the welcome offer.
    const [, message] = sendEmail.mock.calls[0];
    expect(message.subject).toContain('Confirm your subscription');
  });

  it('links to /resubscribe with the guest’s own unsubscribe token', async () => {
    const { rest, cust } = await optedOutGuest();
    await signUp(rest.slug);

    const { sendEmail } = await emailSpy();
    const [, message] = sendEmail.mock.calls[0];
    const link = `https://test.local/resubscribe?token=${cust.unsubscribeToken}`;
    expect(message.html).toContain(link);
    expect(message.text).toContain(link);
  });

  it('changes nothing about the guest and issues no offer', async () => {
    const { rest, cust } = await optedOutGuest();
    await signUp(rest.slug, {
      name: 'Attacker',
      birthdayMonth: '12',
      birthdayDay: '25'
    });

    const after = await row(cust.id);
    expect(after.name).toBe('Nadia');
    expect(after.birthdayMonth).toBe(BIRTHDAY.birthdayMonth);
    expect(after.birthdayDay).toBe(BIRTHDAY.birthdayDay);
    expect(after.emailConsentAt).toEqual(cust.emailConsentAt);
    expect(await offerCount(cust.id)).toBe(0);
  });

  it('sends nothing at all for a paused restaurant, but still says to check the inbox', async () => {
    const { rest } = await optedOutGuest({ pausedAt: new Date() });
    expect(await signUp(rest.slug)).toEqual({ status: 'confirm' });
    expect(await sentTo()).toEqual([]);
  });
});

describe('a signup whose number is already on file', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('is the existing guest: nothing written, the gift re-sent to the address on file', async () => {
    // The welcome goes to the inbox on file, never the one typed.
    const { rest, welcome } = await restaurantWith();
    const cust = await makeCustomer(rest.id, {
      email: 'first@example.test',
      name: 'Nadia',
      phone: PHONE,
      ...BIRTHDAY
    });
    const held = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });

    const result = await signUp(rest.slug, {
      email: 'second@example.test',
      name: 'Somebody Else',
      birthdayMonth: '12',
      birthdayDay: '25'
    });

    expect(result).toMatchObject({ status: 'resent', emailSent: true });
    expect(result && 'token' in (result as object)).toBe(false);

    const after = await row(cust.id);
    expect(after.name).toBe('Nadia');
    expect(after.email).toBe('first@example.test');
    expect(after.birthdayMonth).toBe(BIRTHDAY.birthdayMonth);
    expect(await offerCount(cust.id)).toBe(1);

    const db = await testDb();
    const guests = await db.select().from(customer).where(eq(customer.restaurantId, rest.id));
    expect(guests).toHaveLength(1);

    expect(await sentTo()).toEqual(['first@example.test']);
    const { sendEmail } = await emailSpy();
    const [, message] = sendEmail.mock.calls[0];
    expect(message.html).toContain(`/go/${held.token}`);
  });

  it('matches the number as dialled, not as typed', async () => {
    const { rest, welcome } = await restaurantWith();
    const cust = await makeCustomer(rest.id, { email: 'first@example.test', phone: PHONE });
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id });

    const result = await signUp(rest.slug, { email: 'second@example.test', phone: '212-555-0123' });

    expect(result).toMatchObject({ status: 'resent' });
    const db = await testDb();
    expect(await db.select().from(customer).where(eq(customer.restaurantId, rest.id))).toHaveLength(
      1
    );
  });

  it('lets one person join two restaurants on one number', async () => {
    const a = await restaurantWith();
    const b = await restaurantWith();
    await makeCustomer(a.rest.id, { email: 'first@example.test', phone: PHONE });

    expect(await signUp(b.rest.slug, { email: 'second@example.test' })).toMatchObject({
      status: 'new'
    });
  });

  it('never matches on the number for the demo restaurant', async () => {
    // A prospect running the demo again with a second address and the same
    // phone must be a new guest, or the welcome mails the earlier run's inbox.
    const { rest } = await restaurantWith({ isDemo: true });
    const earlier = await makeCustomer(rest.id, { email: 'first@example.test', phone: PHONE });

    const result = await signUp(rest.slug, { email: 'second@example.test' });

    expect(result).toMatchObject({ status: 'new' });
    expect(result && 'token' in (result as object)).toBe(true);
    expect(await sentTo()).toEqual(['second@example.test']);
    // The earlier run's row made way for the unique index.
    const db = await testDb();
    const holders = await db.select().from(customer).where(eq(customer.restaurantId, rest.id));
    expect(holders.map((c) => c.email)).toEqual(['second@example.test']);
    expect(await row(earlier.id)).toBeUndefined();
  });

  it('defers to the address when both match different guests', async () => {
    // Only reachable from rows written before the number was unique.
    const { rest } = await restaurantWith();
    const byEmail = await makeCustomer(rest.id, { email: 'guest@example.test', name: 'Mail' });
    await makeCustomer(rest.id, { email: 'other@example.test', phone: PHONE, name: 'Phone' });

    const result = await signUp(rest.slug, { name: 'Renamed' });

    expect(result).toMatchObject({ status: 'new' });
    expect((await row(byEmail.id)).name).toBe('Renamed');
    expect(await sentTo()).toEqual(['guest@example.test']);
  });
});

describe('a re-submission for a subscribed address', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('never re-dates a birthday that is already on record', async () => {
    // A movable birthday is a repeatable birthday offer.
    const { rest } = await restaurantWith();
    const cust = await makeCustomer(rest.id, { email: 'guest@example.test', ...BIRTHDAY });

    await signUp(rest.slug, { birthdayMonth: '12', birthdayDay: '25' });

    const after = await row(cust.id);
    expect(after.birthdayMonth).toBe(BIRTHDAY.birthdayMonth);
    expect(after.birthdayDay).toBe(BIRTHDAY.birthdayDay);
  });

  it('does fill a birthday the guest never gave, which is theirs to add', async () => {
    const { rest } = await restaurantWith();
    const cust = await makeCustomer(rest.id, { email: 'guest@example.test' });

    await signUp(rest.slug, { birthdayMonth: '12', birthdayDay: '25' });

    const after = await row(cust.id);
    expect(after.birthdayMonth).toBe(12);
    expect(after.birthdayDay).toBe(25);
  });

  it('still refreshes consent, clears the SMS cache and re-sends the offer', async () => {
    // smsOptedOutAt is a cache of Twilio's block list, so clearing it is safe;
    // emailOptedOutAt is not.
    const { rest } = await restaurantWith();
    const cust = await makeCustomer(rest.id, {
      email: 'guest@example.test',
      name: 'Nadia',
      smsOptedOutAt: new Date('2026-06-01T00:00:00Z')
    });

    const result = await signUp(rest.slug, { name: 'Nadia Renamed' });

    const after = await row(cust.id);
    expect(after.name).toBe('Nadia Renamed');
    expect(after.smsOptedOutAt).toBeNull();
    expect(after.smsConsentAt).toBeInstanceOf(Date);
    expect(result).toMatchObject({ status: 'new' });
    expect(await sentTo()).toEqual(['guest@example.test']);
  });

  it('always re-sends an existing guest their offer, clicked or not', async () => {
    const { rest, welcome } = await restaurantWith();
    const cust = await makeCustomer(rest.id, {
      email: 'guest@example.test',
      name: 'Nadia',
      smsOptedOutAt: new Date('2026-06-01T00:00:00Z'),
      ...BIRTHDAY
    });
    const held = await makeOffer(
      { restaurantId: rest.id, customerId: cust.id, campaignId: welcome.id },
      { clickedAt: new Date('2026-07-02T00:00:00Z') }
    );

    const result = await signUp(rest.slug, {
      name: 'Nadia Renamed',
      birthdayMonth: '12',
      birthdayDay: '25'
    });

    expect(result).toMatchObject({ status: 'resent', emailSent: true });
    expect(result && 'token' in (result as object)).toBe(false);
    const after = await row(cust.id);
    expect(after.name).toBe('Nadia Renamed');
    expect(after.smsOptedOutAt).toBeNull();
    expect(after.birthdayMonth).toBe(BIRTHDAY.birthdayMonth);
    expect(after.birthdayDay).toBe(BIRTHDAY.birthdayDay);
    // Adopted, never re-minted.
    expect(await offerCount(cust.id)).toBe(1);
    expect(await sentTo()).toEqual(['guest@example.test']);
    const { sendEmail } = await emailSpy();
    const [, message] = sendEmail.mock.calls[0];
    expect(message.html).toContain(`/go/${held.token}`);
  });

  it('stores a new guest’s number as E.164, whatever they typed', async () => {
    const { rest } = await restaurantWith();

    const result = await signUp(rest.slug, { phone: '(212) 555-0123' });

    expect(result).toMatchObject({ status: 'new' });
    const db = await testDb();
    const [created] = await db.select().from(customer).where(eq(customer.restaurantId, rest.id));
    expect(created.phone).toBe(PHONE);
  });

  it('snapshots the welcome template’s own link onto the offer it issues', async () => {
    const { rest, template } = await restaurantWith();
    const db = await testDb();
    await db
      .update(offerTemplate)
      .set({ orderingUrl: 'https://order.example/items/tiramisu' })
      .where(eq(offerTemplate.id, template.id));

    await signUp(rest.slug);

    const [issued] = await db.select().from(offer).where(eq(offer.restaurantId, rest.id));
    const [gift] = await db.select().from(offerItem).where(eq(offerItem.offerId, issued.id));
    expect(gift.orderingUrl).toBe('https://order.example/items/tiramisu');
  });

  it('keeps the offer token off the screen for a real restaurant, new signup included', async () => {
    // The token is the in-store door's credential; the message is the only hand-over.
    const { rest } = await restaurantWith();

    const result = await signUp(rest.slug);

    expect(result).toMatchObject({ status: 'new', emailSent: true });
    expect(result && 'token' in (result as object)).toBe(false);
  });

  it('never accepts a new phone number, which is a messaging destination', async () => {
    const { rest } = await restaurantWith();
    const cust = await makeCustomer(rest.id, { email: 'guest@example.test' });

    await signUp(rest.slug, { phone: '+13105559999' });
    expect((await row(cust.id)).phone).toBe(cust.phone);
  });
});
