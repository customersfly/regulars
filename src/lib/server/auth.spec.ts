import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { waited } from '../../tests/support/cloudflare-workers.ts';
import { emailsTo } from '../../tests/support/providers.ts';
import { asRequest, fakeEvent } from '../../tests/support/request.ts';
import { makeUser } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import {
  authConfigProblem,
  authHandler,
  requestSignInCode,
  sessionUser,
  verifySignInCode,
} from './auth.ts';
import { db } from './db/index.ts';
import { verification } from './db/schema.ts';

/** The six-digit code in the last sign-in email to `to`. */
function codeSentTo(to: string): string {
  const text = emailsTo(to).at(-1)?.text ?? '';
  return /Sign-in code: (\d{6})/.exec(text)?.[1] ?? 'none sent';
}

/** One wrong code for `to`, from `ip`. */
function guess(to: string, ip: string) {
  const wrong = codeSentTo(to) === '000000' ? '111111' : '000000';
  return asRequest({}, () => verifySignInCode(to, wrong, ip));
}

const signIn = (to: string, ip: string) =>
  asRequest({}, () => verifySignInCode(to, codeSentTo(to), ip));

describe('signing in with an emailed code', () => {
  test('a code signs the account in and the cookie carries the session', async ({ admin }) => {
    expect(await requestSignInCode(admin.email, '198.51.100.7')).toBe('sent');
    const event = fakeEvent();
    const signedIn = await asRequest(event, () =>
      verifySignInCode(` ${admin.email.toUpperCase()} `, codeSentTo(admin.email), '198.51.100.7'),
    );
    expect(signedIn).toEqual(admin);

    const cookie = [...event.cookieJar].map(([name, value]) => `${name}=${value}`).join('; ');
    expect(await sessionUser(new Headers({ cookie }))).toEqual(admin);
  });

  test('a code works once', async ({ owner }) => {
    await requestSignInCode(owner.email, '198.51.100.7');
    const code = codeSentTo(owner.email);
    const verify = () => asRequest({}, () => verifySignInCode(owner.email, code, '198.51.100.7'));
    expect(await verify()).toEqual(owner);
    expect(await verify()).toBeNull();
  });

  test('a wrong code fails', async ({ owner }) => {
    await requestSignInCode(owner.email, '198.51.100.7');
    expect(await guess(owner.email, '198.51.100.7')).toBeNull();
  });

  test('codes are stored hashed', async ({ owner }) => {
    await requestSignInCode(owner.email, '198.51.100.7');
    const [stored] = await db().select().from(verification);
    expect(stored.value).not.toContain(codeSentTo(owner.email));
  });

  test('an unknown address answers the same and is sent nothing', async ({ email }) => {
    expect(await requestSignInCode('stranger@example.com', '198.51.100.7')).toBe('sent');
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('answers before the code email is sent, as for an unknown address', async ({
    owner,
    email,
  }) => {
    email.sendEmail.mockReturnValueOnce(new Promise(() => {}));
    expect(await requestSignInCode(owner.email, '198.51.100.7')).toBe('sent');
    expect(waited, 'the send is left to the platform').toHaveLength(1);
  });
});

describe('rate limits', () => {
  test('five codes an hour per address from one client, twenty from all', async ({ owner }) => {
    const ask = (ip: string) => requestSignInCode(owner.email, ip);
    for (let i = 0; i < 5; i++) expect(await ask('198.51.100.1')).toBe('sent');
    expect(await ask('198.51.100.1'), 'one client cannot lock the address').toBe('limited');
    for (let i = 0; i < 15; i++) expect(await ask(`198.51.100.${10 + i}`)).toBe('sent');
    expect(await ask('198.51.100.99')).toBe('limited');
  });

  test('one IPv6 client is one client across its /64', async ({ owner }) => {
    const ask = (n: number) => requestSignInCode(owner.email, `2001:db8:1:2::${n}`);
    for (let i = 0; i < 5; i++) await ask(i);
    expect(await ask(99)).toBe('limited');
  });

  test('only a code that is sent spends the shared day, and a spent day refuses everyone alike', async ({
    owner,
  }) => {
    await requestSignInCode('stranger@example.com', '198.51.100.1');
    await requestSignInCode(owner.email, '198.51.100.2');
    const day = sql`select count from rate_limit where key = 'signin:global'`;
    expect(await db().execute<{ count: number }>(day, 'objects')).toEqual([{ count: 1 }]);

    await db().execute(sql`update rate_limit set count = 500 where key = 'signin:global'`);
    expect(await requestSignInCode('stranger@example.com', '198.51.100.3')).toBe('limited');
    expect(await requestSignInCode(owner.email, '198.51.100.4')).toBe('limited');
  });

  test('ten requests an hour per address of origin', async ({ db: _db, email }) => {
    const ask = (to: string) => requestSignInCode(to, '198.51.100.7');
    const known = await makeUser();
    for (let i = 0; i < 10; i++) await ask(`nobody-${i}@example.com`);
    expect(await ask(known.email)).toBe('limited');
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('a stranger’s wrong codes cannot keep a person from signing in', async ({ owner }) => {
    const stranger = async () => {
      for (let i = 0; i < 40; i++) await guess(owner.email, '198.51.100.66');
    };
    await requestSignInCode(owner.email, '198.51.100.7');
    await stranger();
    await requestSignInCode(owner.email, '198.51.100.7');
    await stranger();
    expect(await signIn(owner.email, '198.51.100.7')).toEqual(owner);
    expect(await guess(owner.email, '198.51.100.66')).toBe('limited');
  });

  test('two mistypes and a new code still leave a person their three tries', async ({ owner }) => {
    const home = '198.51.100.7';
    await requestSignInCode(owner.email, home);
    for (let i = 0; i < 2; i++) expect(await guess(owner.email, home)).toBeNull();
    await requestSignInCode(owner.email, home);
    for (let i = 0; i < 2; i++) expect(await guess(owner.email, home)).toBeNull();
    expect(await signIn(owner.email, home)).toEqual(owner);
  });

  test('only a wrong code counts: five an hour for an address from one client, known or not', async ({
    owner,
  }) => {
    const ip = (n: number) => `2001:db8:1:2::${n}`; // one client, across its /64
    for (let i = 0; i < 6; i++) {
      await requestSignInCode(owner.email, `198.51.100.${i}`);
      expect(await signIn(owner.email, ip(i))).toEqual(owner);
    }
    for (const address of [owner.email, 'stranger@example.com']) {
      for (let i = 0; i < 5; i++) expect(await guess(address, ip(i))).toBeNull();
      expect(await guess(address, ip(9))).toBe('limited');
    }
    await requestSignInCode(owner.email, '198.51.100.9');
    expect(await signIn(owner.email, ip(9)), 'the right code is refused too').toBe('limited');
  });

  test('twenty wrong codes an hour from one client over all addresses', async ({ owner }) => {
    for (let i = 0; i < 20; i++) await guess(`nobody-${i}@example.com`, '198.51.100.66');
    expect(await guess(owner.email, '198.51.100.66')).toBe('limited');
    expect(await guess(owner.email, '198.51.100.7'), 'another client is not').toBeNull();
  });

  test('wrong codes sent all at once are all counted', async ({ owner }) => {
    await Promise.all(Array.from({ length: 10 }, () => guess(owner.email, '198.51.100.66')));
    expect(await guess(owner.email, '198.51.100.66')).toBe('limited');
  });
});

// Without the `db` fixture `db()` throws, so reaching for the database fails the test.
it('no cookie, no session and no query', async () => {
  expect(await sessionUser(new Headers())).toBeNull();
});

describe('a deployment', () => {
  const secret = 'x'.repeat(32);
  it.each([
    ['with no secret', '', 'https://regulars.example', /BETTER_AUTH_SECRET/],
    ['with a short secret', 'x'.repeat(31), 'https://regulars.example', /BETTER_AUTH_SECRET/],
    ['with no origin', secret, '', /ORIGIN/],
  ])('%s refuses to start sessions', (_, value, origin, named) => {
    expect(authConfigProblem(value, origin)).toMatch(named);
  });

  it('with both starts them', () => {
    expect(authConfigProblem(secret, 'https://regulars.example')).toBeNull();
  });
});

describe('/api/auth', () => {
  it.each(['/api/auth/verify-email?token=x', '/api/auth/update-user', '/api/auth/ok'])(
    'answers 404 for %s, which the app never calls',
    async (path) => {
      const response = await authHandler(new Request(`http://localhost:5173${path}`));
      expect(response.status).toBe(404);
    },
  );
});
