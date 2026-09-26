import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../../tests/support/db';
import { resetProviders } from '../../../tests/support/providers';
import { makeCustomer, makePartner, makeSignupRestaurant } from '../../../tests/support/seed';
import { guestByEmail, loadSignup, SIGNUP_PHONE, signUpAs } from '../../../tests/support/signup';

// The referral credit: when it is written, when it is not, and that a bad code still signs up.

const FRIEND = { name: 'Alex Friend', email: 'friend@example.test', phone: SIGNUP_PHONE };
const signUp = signUpAs(FRIEND);
const guest = () => guestByEmail(FRIEND.email);

const restaurantWith = async (over: Parameters<typeof makeSignupRestaurant>[0] = {}) =>
  (await makeSignupRestaurant(over)).rest;

describe('a friend’s link on the signup page', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('greets the friend by their referrer’s first name, and nothing more of them', async () => {
    const rest = await restaurantWith();
    const rita = await makeCustomer(rest.id, { name: 'Rita Referrer' });

    const data = await loadSignup(rest.slug, `?ref=${rita.referralCode}`);

    expect(data).toMatchObject({ ref: rita.referralCode, invitedBy: 'Rita' });
    expect(JSON.stringify(data)).not.toContain(rita.id);
    expect(JSON.stringify(data)).not.toContain('Referrer');
  });

  it('hands the page nothing for a code from another restaurant, or none', async () => {
    const rest = await restaurantWith();
    const other = await restaurantWith();
    const stranger = await makeCustomer(other.id);

    for (const query of [`?ref=${stranger.referralCode}`, '?ref=nonsense', '']) {
      expect(await loadSignup(rest.slug, query)).toMatchObject({ ref: null, invitedBy: null });
    }
  });

  it('credits a new guest to the friend whose link they opened', async () => {
    const rest = await restaurantWith();
    const rita = await makeCustomer(rest.id);

    expect(await signUp(rest.slug, { ref: rita.referralCode })).toMatchObject({ status: 'new' });

    expect(await guest()).toMatchObject({ referredByCustomerId: rita.id, partnerId: null });
  });

  it('still signs up a guest whose code names nobody, as direct', async () => {
    const rest = await restaurantWith();

    expect(await signUp(rest.slug, { ref: 'mistyped' })).toMatchObject({ status: 'new' });
    expect((await guest()).referredByCustomerId).toBeNull();
  });

  it('never credits a code from another restaurant', async () => {
    const rest = await restaurantWith();
    const other = await restaurantWith();
    const stranger = await makeCustomer(other.id);

    await signUp(rest.slug, { ref: stranger.referralCode });

    expect((await guest()).referredByCustomerId).toBeNull();
  });

  it('never credits anyone with a guest who was already on the list', async () => {
    const rest = await restaurantWith();
    const rita = await makeCustomer(rest.id);
    await makeCustomer(rest.id, { email: 'friend@example.test' });

    await signUp(rest.slug, { ref: rita.referralCode });

    expect((await guest()).referredByCustomerId).toBeNull();
  });

  it('credits nobody when the referrer signs up again with their own details', async () => {
    const rest = await restaurantWith();
    const rita = await makeCustomer(rest.id, { email: 'friend@example.test' });

    await signUp(rest.slug, { ref: rita.referralCode });

    expect((await guest()).referredByCustomerId).toBeNull();
  });

  it('beats a partner code on the same link, so the friend stays a direct guest', async () => {
    const rest = await restaurantWith();
    const rita = await makeCustomer(rest.id);
    await makePartner(rest.id, { key: 'barber' });

    await signUp(rest.slug, { ref: rita.referralCode, via: 'barber' });

    expect(await guest()).toMatchObject({ referredByCustomerId: rita.id, partnerId: null });
  });

  it('ignores a code on the demo restaurant', async () => {
    const rest = await restaurantWith({ isDemo: true });
    const rita = await makeCustomer(rest.id);

    expect((await loadSignup(rest.slug, `?ref=${rita.referralCode}`)).ref).toBeNull();
    await signUp(rest.slug, { ref: rita.referralCode });
    expect((await guest())?.referredByCustomerId ?? null).toBeNull();
  });
});
