import { describe, expect } from 'vitest';
import { sentTo } from '../../tests/support/providers';
import { routeEvent, settle } from '../../tests/support/requests';
import { makeUser } from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import { actions } from './+page.server';

// The two sign-in steps as the form posts them. Rate limits are real (PGlite),
// so each call comes from its own address unless a case says otherwise. See
// docs/decisions.md, "Sign-in is an emailed code, not a magic link".

type ActionEvent = Parameters<(typeof actions)['sendOtp']>[0];

let n = 0;

async function post(action: 'sendOtp' | 'verifyOtp', fields: Record<string, string>) {
  const event = await routeEvent('/login', { fields, ip: `198.51.100.${++n}` });
  return settle(() => actions[action](event as unknown as ActionEvent));
}

describe('the login form', () => {
  test('mails a code to a known owner and moves to the code step', async ({ db: _db }) => {
    await makeUser({ email: 'owner@test.local' });

    expect(await post('sendOtp', { email: ' Owner@Test.local ' })).toEqual({
      kind: 'data',
      status: 200,
      data: { step: 'code', email: 'owner@test.local' }
    });
    expect(await sentTo()).toEqual(['owner@test.local']);
  });

  test('answers an unknown address exactly like a known one, and mails nothing', async ({
    db: _db
  }) => {
    expect(await post('sendOtp', { email: 'nobody@test.local' })).toEqual({
      kind: 'data',
      status: 200,
      data: { step: 'code', email: 'nobody@test.local' }
    });
    expect(await sentTo()).toEqual([]);
  });

  test('keeps a malformed address on the email step', async ({ db: _db }) => {
    expect(await post('sendOtp', { email: 'not-an-address' })).toMatchObject({
      kind: 'fail',
      status: 400,
      data: { step: 'email', email: 'not-an-address', field: 'email' }
    });
  });

  test('caps how many codes one address can ask for in an hour', async ({ db: _db }) => {
    for (let i = 0; i < 5; i++) await post('sendOtp', { email: 'owner@test.local' });

    // A limit is not the address's fault, so no field is marked wrong.
    expect(await post('sendOtp', { email: 'owner@test.local' })).toMatchObject({
      kind: 'fail',
      status: 429,
      data: { step: 'email', field: null }
    });
  });

  test('refuses a missing code on the code step, without calling Better Auth', async ({
    db: _db
  }) => {
    expect(await post('verifyOtp', { email: 'owner@test.local', otp: ' ' })).toMatchObject({
      kind: 'fail',
      status: 400,
      data: { step: 'code', email: 'owner@test.local' }
    });
  });

  test('answers a wrong code with the one message every wrong code gets', async ({ db: _db }) => {
    await makeUser({ email: 'owner@test.local' });
    await post('sendOtp', { email: 'owner@test.local' });

    expect(await post('verifyOtp', { email: 'owner@test.local', otp: '000000' })).toMatchObject({
      kind: 'fail',
      status: 400,
      data: {
        step: 'code',
        field: 'code',
        message: expect.stringContaining('wrong or has expired')
      }
    });
  });
});
