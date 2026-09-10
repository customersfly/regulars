import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../../tests/support/db';
import { emailSpy, resetProviders, sentTo } from '../../../../tests/support/providers';
import {
  makeCustomer,
  makeOffer,
  makePartner,
  makeRestaurant,
  makeWelcome
} from '../../../../tests/support/seed';
import { campaign, customer, message, offer, offerTemplate } from '$lib/server/db/schema';
import { actions, load } from './+page.server';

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
// Outside the +1212555{1000..9999} range `makeCustomer` mints from, so a
// seeded guest can never collide with the form's number under the unique
// index on (restaurant, phone).
const PHONE = '+12125550123';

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

describe('a signup whose number is already on file', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('is the existing guest: nothing written, the gift re-sent to the address on file', async () => {
    // The second half of "one welcome offer per person": a fresh address with
    // the number already given is not a new guest. Nothing about the row is
    // touched — the submitter proved ownership of neither detail — and the
    // welcome goes to the inbox on file, never the one typed.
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
    // The demo's one list is shared by every prospect; a prospect running it
    // again with a second address and the same phone must be a new guest, or
    // the welcome mails the earlier run's inbox and the walkthrough dead-ends.
    const { rest } = await restaurantWith({ isDemo: true });
    const earlier = await makeCustomer(rest.id, { email: 'first@example.test', phone: PHONE });

    const result = await signUp(rest.slug, { email: 'second@example.test' });

    expect(result).toMatchObject({ status: 'new' });
    expect(result && 'token' in (result as object)).toBe(true);
    expect(await sentTo()).toEqual(['second@example.test']);
    // The earlier run's row made way — the unique index would otherwise have
    // refused the new guest — and only the new one holds the number now.
    const db = await testDb();
    const holders = await db.select().from(customer).where(eq(customer.restaurantId, rest.id));
    expect(holders.map((c) => c.email)).toEqual(['second@example.test']);
    expect(await row(earlier.id)).toBeUndefined();
  });

  it('defers to the address when both match different guests', async () => {
    // Two rows, one holding the typed address and another the typed number:
    // the address wins, since that is the guest the submitter can read mail
    // for. (A restaurant can only reach this state from rows written before
    // the number was unique.)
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

  it('stores a new guest’s number as E.164, whatever they typed', async () => {
    const { rest } = await restaurantWith();

    const result = await signUp(rest.slug, { phone: '(212) 555-0123' });

    expect(result).toMatchObject({ status: 'new' });
    const db = await testDb();
    const [created] = await db.select().from(customer).where(eq(customer.restaurantId, rest.id));
    expect(created.phone).toBe(PHONE);
  });

  it('snapshots the welcome template’s own link onto the offer it issues', async () => {
    const { rest, welcome } = await restaurantWith();
    const db = await testDb();
    await db
      .update(offerTemplate)
      .set({ orderingUrl: 'https://order.example/items/tiramisu' })
      .where(eq(offerTemplate.id, welcome.templateId!));

    await signUp(rest.slug);

    const [issued] = await db.select().from(offer).where(eq(offer.restaurantId, rest.id));
    expect(issued.orderingUrl).toBe('https://order.example/items/tiramisu');
  });

  it('keeps the offer token off the screen for a real restaurant, new signup included', async () => {
    // The token is the whole credential for the in-store door. A public form
    // that handed it to whoever typed in some details would let anyone mint
    // and redeem a gift without controlling the inbox or the phone it went
    // to; the message is the only hand-over (decisions.md §50).
    const { rest } = await restaurantWith();

    const result = await signUp(rest.slug);

    expect(result).toMatchObject({ status: 'new', emailSent: true });
    expect(result && 'token' in (result as object)).toBe(false);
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

/**
 * A partner sign: the same signup page, reached from a branded sign in a local
 * business's window, issuing that sign's own offer so the restaurant can see
 * which partner brought which guests (decisions.md §52).
 */
describe('a partner sign', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  /** A restaurant with its welcome campaign and one sign at `key`. */
  async function withSign(key = 'main-street-barber', over: Record<string, unknown> = {}) {
    const { rest, welcome } = await restaurantWith();
    const sign = await makePartner(rest.id, {
      key,
      name: 'Main Street Barber',
      ...over
    });
    return { rest, welcome, sign };
  }

  /** A submission on the sign's own URL. */
  function signUpVia(slug: string, partner: string, over: Record<string, string> = {}) {
    const form = new FormData();
    form.set('name', 'Nadia');
    form.set('email', 'guest@example.test');
    form.set('phone', PHONE);
    form.set('consent', 'on');
    for (const [key, value] of Object.entries(over)) form.set(key, value);

    return actions.default({
      params: { slug, partner },
      url: new URL(`https://test.local/${slug}/vip/${partner}`),
      request: { formData: async () => form },
      getClientAddress: () => '203.0.113.7',
      cookies: { set: () => {}, get: () => undefined }
    } as unknown as Parameters<(typeof actions)['default']>[0]);
  }

  /**
   * The page's own load. Its declared return type is SvelteKit's widened
   * `void | …` union, which no assertion here can narrow — so the awaited
   * value is cast to what the function actually returns.
   */
  const loadPage = async (slug: string, partner?: string) =>
    (await load({
      params: { slug, partner },
      url: new URL(`https://test.local/${slug}/vip${partner ? `/${partner}` : ''}`)
    } as unknown as Parameters<typeof load>[0])) as {
      restaurant: { name: string; slug: string; offerDescription: string };
      partnerName: string | null;
    };

  /** SvelteKit's `error` and `redirect` both throw; this reads what they threw. */
  async function thrown(fn: () => unknown) {
    try {
      await fn();
      return null;
    } catch (e) {
      return e as { status?: number; location?: string };
    }
  }

  it("shows the sign owner's offer and names the partner", async () => {
    const { rest, sign } = await withSign();

    const data = await loadPage(rest.slug, 'main-street-barber');

    expect(data.partnerName).toBe('Main Street Barber');
    expect(data.restaurant.offerDescription).toBe(sign.template.description);
  });

  it("leaves the restaurant's own page unchanged", async () => {
    const { rest, welcome } = await withSign();

    const data = await loadPage(rest.slug);

    expect(data.partnerName).toBeNull();
    const db = await testDb();
    const [text] = await db
      .select()
      .from(offerTemplate)
      .where(eq(offerTemplate.id, welcome.templateId!));
    expect(data.restaurant.offerDescription).toBe(text.description);
  });

  it("issues the sign's own offer, so the partner can be credited", async () => {
    const { rest, sign } = await withSign();

    const result = await signUpVia(rest.slug, 'main-street-barber');
    expect(result).toMatchObject({ status: 'new' });

    const db = await testDb();
    const [issued] = await db.select().from(offer);
    // The campaign is what every per-partner figure is scoped by, and the text
    // is snapshotted from the sign's template rather than the welcome one.
    expect(issued.campaignId).toBe(sign.campaign.id);
    expect(issued.description).toBe(sign.template.description);
    expect(issued.promoCode).toBe(sign.template.promoCode);
    expect(issued.orderingUrl).toBe(sign.template.orderingUrl);
  });

  it('ledgers the send against the sign, not the welcome campaign', async () => {
    const { rest, sign } = await withSign();

    await signUpVia(rest.slug, 'main-street-barber');

    const db = await testDb();
    const rows = await db.select().from(message);
    expect(rows).toHaveLength(1);
    expect(rows[0].campaignId).toBe(sign.campaign.id);
  });

  it('re-sends a returning guest their original offer instead of a second one', async () => {
    // "One welcome offer per person" across every door. The guest joined at the
    // table, came back through the barber's sign, and holds one gift.
    const { rest, welcome } = await withSign();
    const cust = await makeCustomer(rest.id, { email: 'guest@example.test', phone: PHONE });
    const first = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: welcome.id
    });

    const result = await signUpVia(rest.slug, 'main-street-barber');

    expect(result).toMatchObject({ status: 'resent' });
    expect(await offerCount(cust.id)).toBe(1);
    const db = await testDb();
    const [only] = await db.select().from(offer).where(eq(offer.customerId, cust.id));
    expect(only.id).toBe(first.id);
  });

  it('re-sends a sign guest their sign offer when they come back to the main page', async () => {
    // The mirror of the case above: the first offer wins whichever door the
    // guest returns through.
    const { rest, sign } = await withSign();
    const cust = await makeCustomer(rest.id, { email: 'guest@example.test', phone: PHONE });
    const first = await makeOffer({
      restaurantId: rest.id,
      customerId: cust.id,
      campaignId: sign.campaign.id
    });

    const result = await signUp(rest.slug);

    expect(result).toMatchObject({ status: 'resent' });
    expect(await offerCount(cust.id)).toBe(1);
    const db = await testDb();
    const [only] = await db.select().from(offer).where(eq(offer.customerId, cust.id));
    expect(only.id).toBe(first.id);
  });

  it('ignores a birthday offer the guest is holding, and issues theirs', async () => {
    // Only signup campaigns stand in for the welcome offer — a birthday gift
    // is a different offer and must not be re-sent as this one.
    const { rest } = await withSign();
    const db = await testDb();
    const [template] = await db
      .insert(offerTemplate)
      .values({ restaurantId: rest.id, name: 'Birthday', description: 'A free dessert' })
      .returning();
    const [birthday] = await db
      .insert(campaign)
      .values({
        restaurantId: rest.id,
        type: 'birthday',
        name: 'Birthday offer',
        templateId: template.id,
        status: 'active'
      })
      .returning();
    const cust = await makeCustomer(rest.id, { email: 'guest@example.test', phone: PHONE });
    await makeOffer({ restaurantId: rest.id, customerId: cust.id, campaignId: birthday.id });

    const result = await signUpVia(rest.slug, 'main-street-barber');

    expect(result).toMatchObject({ status: 'new' });
    expect(await offerCount(cust.id)).toBe(2);
  });

  it('404s a key that names no sign, so a typo never looks like a working sign', async () => {
    const { rest } = await withSign();

    const failed = await thrown(() => loadPage(rest.slug, 'no-such-partner'));
    expect(failed?.status).toBe(404);
  });

  it('sends a switched-off sign to the ordinary signup page rather than a dead end', async () => {
    // The sign is still hanging in the window; the guest in front of it must
    // still be able to join.
    const { rest } = await withSign('main-street-barber', { status: 'draft' });

    const failed = await thrown(() => loadPage(rest.slug, 'main-street-barber'));
    expect(failed?.status).toBe(302);
    expect(failed?.location).toBe(`/${rest.slug}/vip`);
  });

  it('gives the welcome offer to a form posted at a sign switched off mid-visit', async () => {
    // A redirect here would throw away a form the guest has just filled in.
    const { rest, welcome } = await withSign('main-street-barber', { status: 'draft' });

    const result = await signUpVia(rest.slug, 'main-street-barber');

    expect(result).toMatchObject({ status: 'new' });
    const db = await testDb();
    const [issued] = await db.select().from(offer);
    expect(issued.campaignId).toBe(welcome.id);
  });

  it('has no signs on the demo restaurant', async () => {
    // Its walkthrough is one route through one offer, and the purge would eat
    // a sign's guests within the week regardless.
    const rest = await makeRestaurant({ slug: 'trattoria-sole', isDemo: true });
    await makeWelcome(rest.id);

    const failed = await thrown(() => loadPage(rest.slug, 'anything'));
    expect(failed?.status).toBe(404);
  });
});
