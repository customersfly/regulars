import { describe, expect, it } from 'vitest';
import { auth, OTP_HTTP_PATHS } from './auth';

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
});
