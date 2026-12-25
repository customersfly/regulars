import { describe, expect } from 'vitest';
import { rateLimit } from '#lib/server/db/schema.js';
import { asRequest } from '../../../tests/support/request.ts';
import { test } from '../../../tests/support/test.ts';
import { requestCode, verifyCode } from './login.remote.ts';

// What the remote wrappers add to `requestSignInCode` and `verifySignInCode` (auth.spec.ts):
// where each refusal is shown, and where a good code goes.

// Kit's own handler behind a remote form (`__.fn`), as the remote endpoint calls it.
type Internals = { __: { fn: (data: object, meta: object, formData: null) => Promise<Output> } };
type Output = { result?: unknown; issues?: { path: (string | number)[]; message: string }[] };

const run = (form: unknown, data: object, ip = '203.0.113.5') =>
  asRequest({ ip, isRemoteRequest: true }, () => (form as Internals).__.fn(data, {}, null));

describe('the sign-in forms', () => {
  test('a malformed address is refused against the field', async ({ email }) => {
    const { issues } = await run(requestCode, { email: 'not-an-address' });
    expect(issues?.map((issue) => issue.path)).toEqual([['email']]);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test.for([
    ['codes asked for', requestCode],
    ['wrong codes', verifyCode],
  ] as const)(
    'a rate limit on %s is a refusal of the whole form, not of a field',
    async ([, form], { owner }) => {
      const wrong = { email: owner.email, code: '000000', next: '' };
      for (let i = 0; i < 5; i++) await run(form, wrong);
      const { issues } = await run(form, wrong);
      expect(issues?.map((issue) => issue.path)).toEqual([[]]);
    },
  );

  test('a good code redirects, to /dashboard when `next` leaves the site', async ({
    owner,
    email,
  }) => {
    await run(requestCode, { email: owner.email });
    const code = /Sign-in code: (\d{6})/.exec(email.sendEmail.mock.calls[0][0].text)?.[1];
    await expect(
      run(verifyCode, { email: owner.email, code, next: '//evil.example' }),
    ).rejects.toMatchObject({
      status: 303,
      location: '/dashboard',
    });
  });

  test('an admin with nowhere asked for lands on the console', async ({ admin, email }) => {
    await run(requestCode, { email: admin.email });
    const code = /Sign-in code: (\d{6})/.exec(email.sendEmail.mock.calls[0][0].text)?.[1];
    await expect(run(verifyCode, { email: admin.email, code, next: '' })).rejects.toMatchObject({
      status: 303,
      location: '/admin',
    });
  });

  test('what cannot be a code or an address is a wrong code, and reaches no database', async ({
    db,
    owner,
  }) => {
    for (const [email, code] of [
      ['a\0b@example.com', '000000'],
      [owner.email, '12345'],
    ]) {
      const { issues } = await run(verifyCode, { email, code, next: '' });
      expect(issues?.map((issue) => issue.path)).toEqual([['code']]);
    }
    expect(await db.$count(rateLimit)).toBe(0);
  });

  test('a wrong code is refused against the code field', async ({ owner }) => {
    const { issues } = await run(verifyCode, { email: owner.email, code: '000000', next: '' });
    expect(issues?.map((issue) => issue.path)).toEqual([['code']]);
  });
});
