import { describe, expect, vi } from 'vitest';
import { CONTACT_EMAIL } from '#lib/constants.js';
import type { EmailMessage } from '#lib/server/email/resend.js';
import { setEnv, testEnv } from '../../../tests/support/env';
import { exhaustRateLimit, rateLimitCount } from '../../../tests/support/rate-limit';
import { remote } from '../../../tests/support/requests';
import { test } from '../../../tests/support/test';
import { sendMessage } from './contact.remote';

// The contact form writes no rows, so the send is the behaviour. The rate
// limits are real (PGlite), which is why each post comes from its own address
// unless a case says otherwise.

const MESSAGE = 'We do about 90 covers a night and almost nobody comes back twice. Help?';

let n = 0;

function post(over: Record<string, string> = {}, ip = `203.0.113.${++n}`) {
  return remote(
    sendMessage,
    {
      name: 'Dana Marsh',
      email: 'Dana@Restaurant.test',
      restaurant: 'The Oak Room',
      phone: '(212) 555-2368',
      message: MESSAGE,
      ...over
    },
    { ip, path: '/contact' }
  );
}

/** The whole-form refusal an outcome carries, or undefined. */
function refusal(outcome: Awaited<ReturnType<typeof post>>) {
  if (outcome.kind !== 'invalid') return undefined;
  return outcome.issues.find((issue) => issue.path.length === 0)?.message;
}

describe('the contact form', () => {
  test('sends the message to the platform notify list, replying to the sender', async ({
    email
  }) => {
    expect(await post()).toMatchObject({ kind: 'data', data: { sent: true, name: 'Dana Marsh' } });

    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    const [to, message] = email.sendEmail.mock.calls[0] as [string[], EmailMessage];
    expect(to).toEqual([testEnv.LEAD_NOTIFY_EMAIL]);
    // EMAIL_FROM is send-only, so Reply must reach the sender; lowercased.
    expect(message.replyTo).toBe('dana@restaurant.test');
    expect(message.subject).toContain('Dana Marsh');
    expect(message.subject).toContain('The Oak Room');
    expect(message.text).toContain(MESSAGE);
    // Dialable from the inbox, not as typed.
    expect(message.html).toContain('tel:+12125552368');
  });

  test.for([
    ['a blank form', { name: '', email: '', message: '' }, ['name', 'email', 'message']],
    [
      'an over-long optional field and a short message',
      { phone: '5'.repeat(200), message: 'hi' },
      ['phone', 'message']
    ]
  ] as const)('reports every wrong field in %s at once', async ([, over, fields], { email }) => {
    const outcome = await post(over);

    expect(outcome.kind).toBe('invalid');
    const { issues } = outcome as Extract<typeof outcome, { kind: 'invalid' }>;
    // Each named under itself, in the order the form shows them.
    expect(issues.map((issue) => issue.path)).toEqual(fields.map((field) => [field]));
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('answers the honeypot with success and sends nothing', async ({ email }) => {
    // An error would teach a bot which field gave it away.
    expect(await post({ website: 'https://example.test' })).toMatchObject({
      kind: 'data',
      data: { sent: true }
    });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('says the message was lost when the send fails, naming the address that works', async ({
    email
  }) => {
    // Nothing is stored, so the failure has to hand over an address.
    email.sendEmail.mockResolvedValueOnce({ ok: false, error: 'Resend is down' });

    expect(refusal(await post())).toContain(CONTACT_EMAIL);
  });

  test('says the message was lost when nobody is set to receive it', async ({ email }) => {
    setEnv({ LEAD_NOTIFY_EMAIL: '' });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(refusal(await post())).toContain(CONTACT_EMAIL);
    // Not silent: a person is waiting on this one.
    expect(logged).toHaveBeenCalled();
    expect(email.sendEmail).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  test('caps how many messages one address can send in an hour', async ({ email }) => {
    // Each from a different IP, so it is the per-address limit under test.
    for (let i = 0; i < 5; i++) await post({ email: 'flood@restaurant.test' });

    expect(refusal(await post({ email: 'flood@restaurant.test' }))).toContain(
      'Try again in an hour'
    );
    expect(email.sendEmail).toHaveBeenCalledTimes(5);
  });

  test('caps how many one IP can send, whatever address it claims', async ({ db: _db }) => {
    const ip = '198.51.100.9';
    for (let i = 0; i < 5; i++) await post({ email: `sender${i}@restaurant.test` }, ip);

    expect(refusal(await post({ email: 'sender9@restaurant.test' }, ip))).toContain(
      'Try again in an hour'
    );
    // The refused post spent nobody else's allowance: not the form's, not that address's.
    expect(await rateLimitCount('contact:global')).toBe(5);
    expect(await rateLimitCount('contact:email:sender9@restaurant.test')).toBeNull();
  });

  test('caps what the whole form sends in a day', async ({ email }) => {
    await exhaustRateLimit('contact:global');

    expect(refusal(await post())).toContain('Try again in an hour');
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});
