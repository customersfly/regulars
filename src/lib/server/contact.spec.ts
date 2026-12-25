import { describe, expect, it } from 'vitest';
import { brand } from '#lib/brand.js';
import { setEnv } from '../../tests/support/env.ts';
import { test } from '../../tests/support/test.ts';
import { contactProblems, sendContactMessage, type ContactMessage } from './contact.ts';

const message: ContactMessage = {
  name: 'Dana Marsh',
  email: 'Dana@Restaurant.test',
  restaurant: 'The Oak Room',
  phone: '',
  message: 'We do about 90 covers a night and almost nobody comes back twice.',
};

describe('contactProblems', () => {
  it('names every wrong field at once, in form order', () => {
    const blank = { name: '', email: '', restaurant: '', phone: '5'.repeat(200), message: 'hi' };
    expect(contactProblems(blank).map(([field]) => field)).toEqual([
      'name',
      'email',
      'phone',
      'message',
    ]);
  });
});

describe('sendContactMessage', () => {
  test('emails the notify list, replying to the sender, and escapes what they typed', async ({
    email,
  }) => {
    const outcome = await sendContactMessage(
      { ...message, message: `${message.message} <b>Help?</b>` },
      '203.0.113.1',
    );
    expect(outcome).toBe('sent');
    const [sent] = email.sendEmail.mock.calls[0];
    expect(sent.to).toEqual(['team@example.com']);
    expect(sent.replyTo).toBe('dana@restaurant.test');
    expect(sent.subject).toContain('The Oak Room');
    expect(sent.html).toContain('&lt;b&gt;Help?&lt;/b&gt;');
  });

  test('falls back to the brand address when no notify list is set', async ({ email }) => {
    setEnv({ LEAD_NOTIFY_EMAIL: '' });
    await sendContactMessage(message, '203.0.113.2');
    expect(email.sendEmail.mock.calls[0][0].to).toEqual([brand.contactEmail]);
  });

  test('says the message was lost when the send fails', async ({ email }) => {
    email.sendEmail.mockResolvedValueOnce({ status: 'failed', error: 'down' });
    expect(await sendContactMessage(message, '203.0.113.3')).toBe('lost');
  });

  test('caps one address of origin at five an hour', async ({ email }) => {
    for (let i = 0; i < 5; i++)
      await sendContactMessage({ ...message, email: `s${i}@x.test` }, '198.51.100.9');
    expect(await sendContactMessage(message, '198.51.100.9')).toBe('limited');
    expect(email.sendEmail).toHaveBeenCalledTimes(5);
  });
});
