import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import { resetProviders, sentTo } from '../../tests/support/providers';
import { formEvent } from '../../tests/support/requests';
import { makeUser } from '../../tests/support/seed';
import { actions } from './+page.server';

/**
 * The two sign-in steps as the form posts them. Rate limits are real (PGlite),
 * so each call comes from its own address unless a case says otherwise.
 */

type ActionEvent = Parameters<(typeof actions)['sendOtp']>[0];

let n = 0;

function post(
  action: 'sendOtp' | 'verifyOtp',
  fields: Record<string, string>,
  ip = `198.51.100.${++n}`
) {
  return actions[action]({
    ...formEvent('https://test.local/login', fields),
    getClientAddress: () => ip
  } as unknown as ActionEvent);
}

describe('the login form', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('mails a code to a known owner and moves to the code step', async () => {
    await makeUser({ email: 'owner@test.local' });

    const result = await post('sendOtp', { email: ' Owner@Test.local ' });

    expect(result).toEqual({ step: 'code', email: 'owner@test.local' });
    expect(await sentTo()).toEqual(['owner@test.local']);
  });

  it('answers an unknown address exactly like a known one, and mails nothing', async () => {
    const result = await post('sendOtp', { email: 'nobody@test.local' });

    expect(result).toEqual({ step: 'code', email: 'nobody@test.local' });
    expect(await sentTo()).toEqual([]);
  });

  it('keeps a malformed address on the email step', async () => {
    const result = await post('sendOtp', { email: 'not-an-address' });

    expect(result).toMatchObject({
      status: 400,
      data: { step: 'email', email: 'not-an-address', field: 'email' }
    });
  });

  it('caps how many codes one address can ask for in an hour', async () => {
    for (let i = 0; i < 5; i++) await post('sendOtp', { email: 'owner@test.local' });

    const result = await post('sendOtp', { email: 'owner@test.local' });

    // A limit is not the address's fault, so no field is marked wrong.
    expect(result).toMatchObject({ status: 429, data: { step: 'email', field: null } });
  });

  it('refuses a missing code on the code step, without calling Better Auth', async () => {
    const result = await post('verifyOtp', { email: 'owner@test.local', otp: ' ' });

    expect(result).toMatchObject({
      status: 400,
      data: { step: 'code', email: 'owner@test.local' }
    });
  });

  it('answers a wrong code with the one message every wrong code gets', async () => {
    await makeUser({ email: 'owner@test.local' });
    await post('sendOtp', { email: 'owner@test.local' });

    const result = await post('verifyOtp', { email: 'owner@test.local', otp: '000000' });

    expect(result).toMatchObject({
      status: 400,
      data: {
        step: 'code',
        field: 'code',
        message: expect.stringContaining('wrong or has expired')
      }
    });
  });
});
