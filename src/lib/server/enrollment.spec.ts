import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { resetProviders, sentTo } from '../../tests/support/providers';
import { makeCustomer, makePartner, makeRestaurant, makeWelcome } from '../../tests/support/seed';
import { customer, offerTemplate } from './db/schema';
import { attributionFor, enroll, parseSignup, signupPolicy, type SignupInput } from './enrollment';

/**
 * Enrollment through its own interface, no request in sight. The signup
 * route's specs cover the same rules end to end through the form.
 */

const CTX = { origin: 'https://test.local', clientAddress: '203.0.113.7' };
const PHONE = '+12125550123';

const input = (over: Partial<SignupInput> = {}): SignupInput => ({
  name: 'Nadia',
  email: 'guest@example.test',
  phone: PHONE,
  birthdayMonth: null,
  birthdayDay: null,
  via: '',
  ref: '',
  ...over
});

async function restaurantWith(over: Parameters<typeof makeRestaurant>[0] = {}) {
  const rest = await makeRestaurant(over);
  await makeWelcome(rest.id);
  return rest;
}

describe('parseSignup', () => {
  const form = {
    name: ' Nadia ',
    email: ' Guest@Example.TEST ',
    phone: '(212) 555-0123',
    birthdayMonth: '3',
    birthdayDay: '14',
    consent: true,
    via: '',
    ref: ''
  };

  it('normalises what it keeps', () => {
    expect(parseSignup(form)).toEqual({
      input: {
        name: 'Nadia',
        email: 'guest@example.test',
        phone: PHONE,
        birthdayMonth: 3,
        birthdayDay: 14,
        via: '',
        ref: ''
      }
    });
  });

  it('names the field a refusal is about', () => {
    expect(parseSignup({ ...form, name: ' ' })).toMatchObject({ problem: { field: 'name' } });
    expect(parseSignup({ ...form, email: 'nope' })).toMatchObject({ problem: { field: 'email' } });
    expect(parseSignup({ ...form, phone: '555' })).toMatchObject({ problem: { field: 'phone' } });
    expect(parseSignup({ ...form, birthdayDay: '30', birthdayMonth: '2' })).toMatchObject({
      problem: { field: 'birthday' }
    });
    expect(parseSignup({ ...form, birthdayDay: 'x' })).toMatchObject({
      problem: { field: 'birthday' }
    });
    expect(parseSignup({ ...form, consent: false })).toMatchObject({
      problem: { field: 'consent' }
    });
  });

  it('allows a birthday left out altogether', () => {
    expect(parseSignup({ ...form, birthdayMonth: '', birthdayDay: '' })).toMatchObject({
      input: { birthdayMonth: null, birthdayDay: null }
    });
  });
});

describe('enroll', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('adds a new guest, issues their welcome and sends it', async () => {
    const rest = await restaurantWith();
    const outcome = await enroll(rest, input(), CTX);

    expect(outcome).toMatchObject({ status: 'new', token: null, emailSent: true });
    expect(await sentTo()).toEqual(['guest@example.test']);
  });

  it('re-sends a returning guest the offer they hold', async () => {
    const rest = await restaurantWith();
    await enroll(rest, input(), CTX);

    expect(await enroll(rest, input({ name: 'Nadia R' }), CTX)).toMatchObject({
      status: 'resent',
      emailSent: true
    });
  });

  it('asks an unsubscribed address to confirm, and changes nothing', async () => {
    const rest = await restaurantWith();
    const optedOut = new Date('2026-07-01T12:00:00Z');
    const cust = await makeCustomer(rest.id, {
      email: 'guest@example.test',
      emailOptedOutAt: optedOut
    });

    expect(await enroll(rest, input({ name: 'Someone else' }), CTX)).toEqual({ status: 'confirm' });
    const db = await testDb();
    const [row] = await db.select().from(customer).where(eq(customer.id, cust.id));
    expect(row).toMatchObject({ emailOptedOutAt: optedOut, name: cust.name });
  });

  it('refuses once the inbox has been mailed its hour’s worth', async () => {
    const rest = await restaurantWith();
    for (let i = 0; i < signupPolicy(rest).caps.perInbox; i++) await enroll(rest, input(), CTX);
    expect(await enroll(rest, input(), CTX)).toEqual({ status: 'limited' });
  });

  it('reports a restaurant with nothing to give rather than minting an empty offer', async () => {
    const rest = await restaurantWith();
    const db = await testDb();
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.restaurantId, rest.id));
    expect(await enroll(rest, input(), CTX)).toEqual({ status: 'unavailable' });
  });
});

describe('the demo’s signup policy', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('hands a new demo guest their token, and a restaurant’s never', async () => {
    const demo = await restaurantWith({ isDemo: true });
    const real = await restaurantWith();

    const shown = await enroll(demo, input(), CTX);
    const hidden = await enroll(real, input(), CTX);

    expect(shown).toMatchObject({ status: 'new', token: expect.any(String) });
    expect(hidden).toMatchObject({ status: 'new', token: null });
  });

  it('starts a returning number over instead of matching it', async () => {
    const demo = await restaurantWith({ isDemo: true });
    await enroll(demo, input({ email: 'first@example.test' }), CTX);

    const second = await enroll(demo, input({ email: 'second@example.test' }), CTX);

    expect(second).toMatchObject({ status: 'new' });
    const db = await testDb();
    const guests = await db.select().from(customer).where(eq(customer.restaurantId, demo.id));
    expect(guests.map((g) => g.email)).toEqual(['second@example.test']);
  });

  it('credits nobody', async () => {
    const demo = await restaurantWith({ isDemo: true });
    const partner = await makePartner(demo.id, { key: 'barber' });
    expect(await attributionFor(demo, { via: partner.key, ref: '' })).toEqual({
      referrer: undefined,
      partner: undefined
    });
  });
});

describe('attributionFor', () => {
  beforeEach(resetDb);

  it('prefers a friend’s link to a partner’s code on the same link', async () => {
    const rest = await restaurantWith();
    const partner = await makePartner(rest.id, { key: 'barber' });
    const rita = await makeCustomer(rest.id, { name: 'Rita Moreno' });

    const both = await attributionFor(rest, { via: partner.key, ref: rita.referralCode });
    expect(both).toMatchObject({
      referrer: { id: rita.id, firstName: 'Rita' },
      partner: undefined
    });

    const partnerOnly = await attributionFor(rest, { via: partner.key, ref: 'mistyped' });
    expect(partnerOnly.partner?.id).toBe(partner.id);
  });
});
