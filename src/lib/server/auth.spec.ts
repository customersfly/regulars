import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import { emailSpy, resetProviders } from '../../tests/support/providers';
import { makeUser } from '../../tests/support/seed';
import { auth, OTP_HTTP_PATHS, sendSignInCode } from './auth';

// The login form calls `auth.api.*` behind the app's own rate limits. The same
// operations over HTTP would skip them, so the mounted handler must refuse.

const post = (path: string) =>
  auth.handler(
    new Request(`https://test.local/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://test.local' },
      body: JSON.stringify({ email: 'owner@test.local', type: 'sign-in', otp: '000000' })
    })
  );

describe('the mounted Better Auth handler', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('serves no email-OTP endpoint over HTTP', async () => {
    expect(OTP_HTTP_PATHS).toContain('/email-otp/send-verification-otp');
    expect(OTP_HTTP_PATHS).toContain('/sign-in/email-otp');
    for (const path of OTP_HTTP_PATHS) {
      expect((await post(path)).status, path).toBe(404);
    }
  });

  it('still serves the session endpoint the header relies on', async () => {
    // Proves the URL shape above reaches the handler, so the 404s mean "disabled".
    const res = await auth.handler(new Request('https://test.local/api/auth/get-session'));
    expect(res.status).toBe(200);
  });

  // `disabledPaths` must stay an HTTP-router rule: if the server-side call ever
  // started honouring it, the login form would mail no codes and nobody could
  // sign in, with every assertion above still passing.
  it('still mails a code through the server-side call the login form uses', async () => {
    // `disableSignUp: true` means an unknown address sends nothing, so seed the account.
    await makeUser({ email: 'owner@test.local' });

    expect(await sendSignInCode('owner@test.local')).toBe(true);

    const { sendEmail } = await emailSpy();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toBe('owner@test.local');
  });
});
