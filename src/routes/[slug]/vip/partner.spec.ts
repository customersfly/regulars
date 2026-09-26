import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../../tests/support/db';
import { resetProviders } from '../../../tests/support/providers';
import { makeCustomer, makePartner, makeSignupRestaurant } from '../../../tests/support/seed';
import { setPartnerRetired } from '$lib/server/partners';
import { guestByEmail, loadSignup, SIGNUP_PHONE, signUpAs } from '../../../tests/support/signup';

// The partner credit: when it is written, when it is not, and that an unknown key still signs up.

const GUEST = { name: 'Nadia', email: 'guest@example.test', phone: SIGNUP_PHONE };
const signUp = signUpAs(GUEST);
const guest = () => guestByEmail(GUEST.email);

const restaurantWith = async (over: Parameters<typeof makeSignupRestaurant>[0] = {}) =>
  (await makeSignupRestaurant(over)).rest;

describe('a partner code on the signup page', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('hands the page only a key that names one of this restaurant’s partners', async () => {
    const rest = await restaurantWith();
    const other = await restaurantWith();
    await makePartner(rest.id, { key: 'barber' });
    await makePartner(other.id, { key: 'gym' });

    expect((await loadSignup(rest.slug, '?via=BARBER')).via).toBe('barber');
    // Another restaurant's key, a mistyped one, and none at all look alike to
    // the page: a signup form with nothing carried over.
    expect((await loadSignup(rest.slug, '?via=gym')).via).toBeNull();
    expect((await loadSignup(rest.slug, '?via=nonsense')).via).toBeNull();
    expect((await loadSignup(rest.slug)).via).toBeNull();
  });

  it('credits a new guest to the partner whose code they scanned', async () => {
    const rest = await restaurantWith();
    const barber = await makePartner(rest.id, { key: 'barber' });

    await signUp(rest.slug, { via: 'barber' });

    expect((await guest()).partnerId).toBe(barber.id);
  });

  it('still signs up a guest whose code names no partner, as direct', async () => {
    // A printed code must never turn a guest away — a mistyped key is a guest
    // who joined, credited to nobody.
    const rest = await restaurantWith();

    expect(await signUp(rest.slug, { via: 'mistyped' })).toMatchObject({ status: 'new' });
    expect((await guest()).partnerId).toBeNull();
  });

  it('never credits a partner with a guest who was already on the list', async () => {
    const rest = await restaurantWith();
    await makePartner(rest.id, { key: 'barber' });
    await makeCustomer(rest.id, { email: 'guest@example.test' });

    await signUp(rest.slug, { via: 'barber' });

    expect((await guest()).partnerId).toBeNull();
  });

  it('credits a retired partner, whose sign may still be in the window', async () => {
    const rest = await restaurantWith();
    const barber = await makePartner(rest.id, { key: 'barber' });
    await setPartnerRetired(rest.id, 'barber', true);

    await signUp(rest.slug, { via: 'barber' });

    expect((await guest()).partnerId).toBe(barber.id);
  });

  it('ignores a key on the demo restaurant', async () => {
    const rest = await restaurantWith({ isDemo: true });
    await makePartner(rest.id, { key: 'barber' });

    expect((await loadSignup(rest.slug, '?via=barber')).via).toBeNull();
    await signUp(rest.slug, { via: 'barber' });
    expect((await guest()).partnerId).toBeNull();
  });
});
