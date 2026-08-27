import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { emailSpy, resetProviders, sentTo } from '../../../tests/support/providers';
import { makeCustomer, makeOffer, makeRestaurant, makeWelcome } from '../../../tests/support/seed';
import { customer, offer } from '$lib/server/db/schema';
import { actions } from './+page.server';

/**
 * What a public, unauthenticated signup POST is allowed to do to a guest who
 * already exists.
 *
 * The form is keyed on an email address, which is not a secret and not a
 * credential — anyone can submit anyone's. Everything here is a statement
 * about that: which fields a stranger may change (as few as possible), and
 * what happens when the address has unsubscribed (nothing, until they confirm
 * from their own inbox). See decisions.md, "Re-subscribing needs proof of
 * inbox ownership".
 */

const OPTED_OUT = new Date('2026-07-01T12:00:00Z');
const BIRTHDAY = { birthdayMonth: 3, birthdayDay: 14 };

/** A real (non-demo) restaurant with its welcome campaign. */
async function restaurantWith(over: Parameters<typeof makeRestaurant>[0] = {}) {
  const rest = await makeRestaurant(over);
  const { campaign: welcome } = await makeWelcome(rest.id);
  return { rest, welcome };
}

/**
 * A signup submission. Defaults to a valid, consented form so each test only
 * writes down the field it is actually about.
 */
function signUp(
  slug: string,
  over: Record<string, string> = {},
  opts: { consent?: boolean } = {}
) {
  const form = new FormData();
  form.set('name', 'Nadia');
  form.set('email', 'guest@example.test');
  form.set('phone', '+12125551234');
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
    // The whole point. `emailOptedOutAt` is what every automated send filters
    // on, and the form proves nothing about who submitted it.
    const { rest, cust } = await optedOutGuest();
    await signUp(rest.slug);
    expect((await row(cust.id)).emailOptedOutAt).toEqual(OPTED_OUT);
  });

  it('sends one confirmation and nothing else', async () => {
    const { rest } = await optedOutGuest();
    expect(await signUp(rest.slug)).toEqual({ status: 'confirm' });

    const { sendEmail } = await emailSpy();
    expect(await sentTo()).toEqual(['guest@example.test']);
    // The confirmation, not the welcome offer — an opted-out address must not
    // receive marketing, and this message carries none.
    const [, message] = sendEmail.mock.calls[0];
    expect(message.subject).toContain('Confirm your subscription');
  });

  it('links to /resubscribe with the guest’s own unsubscribe token', async () => {
    // That token is the credential: it only ever travels to this inbox, which
    // is what makes the click proof of ownership.
    const { rest, cust } = await optedOutGuest();
    await signUp(rest.slug);

    const { sendEmail } = await emailSpy();
    const [, message] = sendEmail.mock.calls[0];
    const link = `https://test.local/resubscribe?token=${cust.unsubscribeToken}`;
    expect(message.html).toContain(link);
    expect(message.text).toContain(link);
  });

  it('changes nothing about the guest and issues no offer', async () => {
    // A stranger submitting the form must not be able to edit a profile or
    // mint an offer against it, whatever they type.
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
    // Pausing suppresses every send without exception; the on-screen copy is
    // the same either way, so the response never reports the pause.
    const { rest } = await optedOutGuest({ pausedAt: new Date() });
    expect(await signUp(rest.slug)).toEqual({ status: 'confirm' });
    expect(await sentTo()).toEqual([]);
  });
});

describe('a re-submission for a subscribed address', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('never re-dates a birthday that is already on record', async () => {
    // A movable birthday is a repeatable birthday offer, claimable by anyone
    // who knows the address.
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
    // The behaviour this change is *not* meant to alter. smsOptedOutAt is a
    // cache of Twilio's block list (decisions.md §2), so clearing it is safe;
    // emailOptedOutAt is not, which is why only one of them moves here.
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
    // An offer is a tracked ordering link that never lapses, so there is no
    // "already used or expired" branch any more: the guest adopts the offer
    // they hold and it is re-sent to the inbox — the same link, still working.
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
    // The token never reaches the screen for an existing address — only the
    // inbox proves ownership.
    expect(result && 'token' in (result as object)).toBe(false);
    const after = await row(cust.id);
    expect(after.name).toBe('Nadia Renamed');
    expect(after.smsOptedOutAt).toBeNull();
    // Fill-once holds here too — the half of the rule a stranger could abuse.
    expect(after.birthdayMonth).toBe(BIRTHDAY.birthdayMonth);
    expect(after.birthdayDay).toBe(BIRTHDAY.birthdayDay);
    // Adopted, never re-minted: still the one offer, re-sent to the inbox.
    expect(await offerCount(cust.id)).toBe(1);
    expect(await sentTo()).toEqual(['guest@example.test']);
    const { sendEmail } = await emailSpy();
    const [, message] = sendEmail.mock.calls[0];
    expect(message.html).toContain(`/go/${held.token}`);
  });

  it('never accepts a new phone number, which is a messaging destination', async () => {
    // Unchanged by this work, asserted here because it is the same rule: an
    // unverified submission cannot repoint where a guest's messages go.
    const { rest } = await restaurantWith();
    const cust = await makeCustomer(rest.id, { email: 'guest@example.test' });

    await signUp(rest.slug, { phone: '+13105559999' });
    expect((await row(cust.id)).phone).toBe(cust.phone);
  });
});
