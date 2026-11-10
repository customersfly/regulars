import { describe, expect, onTestFinished, vi } from 'vitest';
import { sentTo } from '../../../tests/support/providers';
import { exhaustRateLimit, rateLimitCount } from '../../../tests/support/rate-limit';
import { routeEvent, settle } from '../../../tests/support/requests';
import { makeUser } from '../../../tests/support/seed';
import { test } from '../../../tests/support/test';
import { actions } from './+page.server';

// The two sign-in steps as the form posts them. Rate limits are real (PGlite),
// so each call comes from its own address unless a case says otherwise. See
// docs/decisions.md, "Sign-in is an emailed code, not a magic link".

type ActionEvent = Parameters<(typeof actions)['sendOtp']>[0];

let n = 0;

async function post(
  action: 'sendOtp' | 'verifyOtp',
  fields: Record<string, string>,
  ip = `198.51.100.${++n}`
) {
  const event = await routeEvent('/login', { fields, ip });
  return settle(() => actions[action](event as unknown as ActionEvent));
}

describe('the login form', () => {
  test('mails a code to a known owner and moves to the code step', async ({ db: _db }) => {
    await makeUser({ email: 'owner@test.local' });

    expect(await post('sendOtp', { email: ' Owner@Test.local ' })).toEqual({
      kind: 'data',
      status: 200,
      data: { step: 'code', email: 'owner@test.local', redirect: '' }
    });
    expect(await sentTo()).toEqual(['owner@test.local']);
  });

  test('answers an unknown address exactly like a known one, and mails nothing', async ({
    db: _db
  }) => {
    expect(await post('sendOtp', { email: 'nobody@test.local' })).toEqual({
      kind: 'data',
      status: 200,
      data: { step: 'code', email: 'nobody@test.local', redirect: '' }
    });
    expect(await sentTo()).toEqual([]);
  });

  test('answers a known address whose code could not be mailed like any other', async ({
    email
  }) => {
    await makeUser({ email: 'owner@test.local' });
    email.sendEmail.mockResolvedValueOnce({ ok: false, error: 'Resend is down' });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());

    expect(await post('sendOtp', { email: 'owner@test.local' })).toEqual({
      kind: 'data',
      status: 200,
      data: { step: 'code', email: 'owner@test.local', redirect: '' }
    });
    // Said to us, not to whoever is asking.
    expect(logged).toHaveBeenCalled();
  });

  test('keeps a malformed address on the email step', async ({ db: _db }) => {
    expect(await post('sendOtp', { email: 'not-an-address' })).toMatchObject({
      kind: 'fail',
      status: 400,
      data: { step: 'email', email: 'not-an-address', field: 'email' }
    });
  });

  // A form posted before the page's script loads is a full-page post, which
  // drops `?redirect=`; the answer is then the only place it survives.
  test.for([
    ['a code sent', 'owner@test.local', '/dashboard/oak/campaigns', '/dashboard/oak/campaigns'],
    ['a refusal', 'not-an-address', '/dashboard/oak/campaigns', '/dashboard/oak/campaigns'],
    ['an outside address, which it drops', 'owner@test.local', '//evil.example', '']
  ] as const)(
    'hands back where the visitor was going with %s',
    async ([, email, redirect, echoed], { db: _db }) => {
      expect(await post('sendOtp', { email, redirect })).toMatchObject({
        data: { redirect: echoed }
      });
    }
  );

  test('caps how many codes one address can ask for in an hour', async ({ db: _db }) => {
    for (let i = 0; i < 5; i++) await post('sendOtp', { email: 'owner@test.local' });

    // A limit is not the address's fault, so no field is marked wrong.
    expect(await post('sendOtp', { email: 'owner@test.local' })).toMatchObject({
      kind: 'fail',
      status: 429,
      data: { step: 'email', field: null }
    });
  });

  // One client past its own cap could otherwise close sign-in for everyone.
  test('charges nobody else for a client that is over its own cap', async ({ db: _db }) => {
    const ip = '203.0.113.7';
    await exhaustRateLimit(`otp:ip:${ip}`);

    expect(await post('sendOtp', { email: 'owner@test.local' }, ip)).toMatchObject({
      kind: 'fail',
      status: 429
    });
    expect(await rateLimitCount('otp:global')).toBeNull();
    expect(await rateLimitCount('otp:email:owner@test.local')).toBeNull();
  });

  test.for([
    [
      'an owner back where they were going',
      'owner',
      '/dashboard/oak/campaigns',
      '/dashboard/oak/campaigns'
    ],
    [
      'an owner on their dashboard, never at an outside address',
      'owner',
      '//evil.example',
      '/dashboard'
    ],
    ['an admin on the admin pages', 'admin', '', '/admin']
  ] as const)(
    'signs in with the mailed code and lands %s',
    async ([, role, redirect, lands], { email }) => {
      await makeUser({ email: 'owner@test.local', role });
      await post('sendOtp', { email: 'owner@test.local' });
      const otp = /[0-9]{6}/.exec(email.sendEmail.mock.calls[0][1].text)![0];

      expect(await post('verifyOtp', { email: 'owner@test.local', otp, redirect })).toEqual({
        kind: 'redirect',
        status: 303,
        location: lands
      });
    }
  );

  test('refuses a missing code on the code step, without calling Better Auth', async ({
    db: _db
  }) => {
    expect(await post('verifyOtp', { email: 'owner@test.local', otp: ' ' })).toMatchObject({
      kind: 'fail',
      status: 400,
      data: { step: 'code', email: 'owner@test.local', redirect: '' }
    });
  });

  test('answers a wrong code with the one message every wrong code gets', async ({ db: _db }) => {
    await makeUser({ email: 'owner@test.local' });
    await post('sendOtp', { email: 'owner@test.local' });

    // Four tries: the last is out of attempts, which only a real account can be.
    for (let attempt = 1; attempt <= 4; attempt++) {
      expect(await post('verifyOtp', { email: 'owner@test.local', otp: '000000' })).toMatchObject({
        kind: 'fail',
        status: 400,
        data: {
          step: 'code',
          field: 'code',
          message: expect.stringContaining('wrong or has expired')
        }
      });
    }
  });
});
