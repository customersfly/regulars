import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import { emailSpy, resetProviders } from '../../tests/support/providers';
import type { EmailMessage } from '$lib/server/email/resend';
import { actions } from './+page.server';

/**
 * The contact form writes nothing, so the send is the behaviour. The rate
 * limits are real (PGlite), which is why each case posts from its own address and IP.
 */

/** The notify address from .env.test. */
const NOTIFY = 'leads@test.local';

const MESSAGE = 'We do about 90 covers a night and almost nobody comes back twice. Help?';

let n = 0;

function post(over: Record<string, string> = {}, ip = `203.0.113.${++n}`) {
  const form = new FormData();
  form.set('name', 'Dana Marsh');
  form.set('email', 'Dana@Restaurant.test');
  form.set('restaurant', 'The Oak Room');
  form.set('phone', '(212) 555-2368');
  form.set('message', MESSAGE);
  for (const [key, value] of Object.entries(over)) form.set(key, value);

  return actions.default({
    request: { formData: async () => form },
    getClientAddress: () => ip
  } as unknown as Parameters<(typeof actions)['default']>[0]);
}

/** Every send addressed to the notify list, with the recipients it went to. */
async function sends(): Promise<[string, EmailMessage][]> {
  const { sendEmail } = await emailSpy();
  return sendEmail.mock.calls
    .filter((call) => String(call[0]).includes(NOTIFY))
    .map((call) => [String(call[0]), call[1] as EmailMessage]);
}

describe('the contact form', () => {
  beforeEach(async () => {
    await resetDb();
    await resetProviders();
  });

  it('sends the message to the platform notify list, replying to the sender', async () => {
    const result = await post();
    expect(result).toMatchObject({ sent: true });

    const sent = await sends();
    expect(sent).toHaveLength(1);
    const [to, message] = sent[0];
    expect(to).toContain(NOTIFY);
    // EMAIL_FROM is send-only, so Reply must reach the sender; lowercased.
    expect(message.replyTo).toBe('dana@restaurant.test');
    expect(message.subject).toContain('Dana Marsh');
    expect(message.subject).toContain('The Oak Room');
    expect(message.text).toContain(MESSAGE);
    expect(message.html).toContain('mailto:dana@restaurant.test');
    // Dialable from the inbox, not as typed.
    expect(message.html).toContain('tel:+12125552368');
  });

  it('keeps what was typed when a field is wrong, and sends nothing', async () => {
    const result = await post({ email: 'not-an-address' });
    expect(result).toMatchObject({
      status: 400,
      data: { field: 'email', name: 'Dana Marsh', message: MESSAGE }
    });
    expect(await sends()).toHaveLength(0);
  });

  it('refuses a message too short to answer', async () => {
    const result = await post({ message: 'hi' });
    expect(result).toMatchObject({ status: 400, data: { field: 'message' } });
    expect(await sends()).toHaveLength(0);
  });

  it('answers the honeypot with success and sends nothing', async () => {
    // An error would teach a bot which field gave it away.
    const result = await post({ website: 'https://example.test' });
    expect(result).toMatchObject({ sent: true });
    expect(await sends()).toHaveLength(0);
  });

  it('says the message was lost when the send fails, rather than thanking them', async () => {
    // Nothing is stored, so the failure has to hand over an address that works.
    const { sendEmail } = await emailSpy();
    sendEmail.mockResolvedValueOnce({ ok: false, error: 'Resend is down' });

    const result = await post();
    expect(result).toMatchObject({ status: 502 });
    expect((result as { data: { error: string } }).data.error).toContain('will@customersfly.com');
  });

  it('caps how many messages one address can send in an hour', async () => {
    const address = 'flood@restaurant.test';
    // Each from a different IP, so it is the per-address limit under test.
    for (let i = 0; i < 5; i++) await post({ email: address });
    const result = await post({ email: address });

    expect(result).toMatchObject({ status: 429 });
    expect(await sends()).toHaveLength(5);
  });

  it('caps how many one IP can send, whatever address it claims', async () => {
    const ip = '198.51.100.9';
    for (let i = 0; i < 5; i++) await post({ email: `sender${i}@restaurant.test` }, ip);
    const result = await post({ email: 'sender9@restaurant.test' }, ip);

    expect(result).toMatchObject({ status: 429 });
  });
});
