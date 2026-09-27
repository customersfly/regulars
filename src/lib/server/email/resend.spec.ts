import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { setEnv } from '../../../tests/support/env';
import { interceptRequests, RESEND_SEND_URL, server } from '../../../tests/support/msw';

// The real adapter against a fake Resend. It runs in the `isolated` project,
// which does not mock this module; the unconfigured cases go through `setEnv`.
interceptRequests();

async function freshSendEmail() {
  vi.resetModules();
  return import('./resend');
}

const message = {
  subject: 'Your table',
  html: '<p>Hello</p>',
  text: 'Hello'
};

/** Captures the request Resend would have received. */
function captureSend(respond: () => Response) {
  const seen: { body: Record<string, unknown>; auth: string | null }[] = [];
  server.use(
    http.post(RESEND_SEND_URL, async ({ request }) => {
      seen.push({
        body: (await request.json()) as Record<string, unknown>,
        auth: request.headers.get('authorization')
      });
      return respond();
    })
  );
  return seen;
}

describe('sendEmail', () => {
  it('returns the provider id on success', async () => {
    captureSend(() => HttpResponse.json({ id: 're_12345' }));
    const { sendEmail } = await freshSendEmail();

    expect(await sendEmail('guest@example.test', message)).toEqual({ ok: true, id: 're_12345' });
  });

  it.each(['rate_limit_exceeded', 'daily_quota_exceeded', 'monthly_quota_exceeded'])(
    'flags %s as worth retrying',
    async (name) => {
      // Nothing was sent, so the caller gives the claim back.
      captureSend(() => HttpResponse.json({ name, message: 'slow down' }, { status: 429 }));
      const { sendEmail } = await freshSendEmail();

      const result = await sendEmail('guest@example.test', message);
      expect(result.ok).toBe(false);
      expect(result.rateLimited).toBe(true);
    }
  );

  it('does not flag an ordinary rejection as retryable', async () => {
    captureSend(() =>
      HttpResponse.json({ name: 'validation_error', message: 'invalid to' }, { status: 422 })
    );
    const { sendEmail } = await freshSendEmail();

    const result = await sendEmail('nope', message);
    expect(result.ok).toBe(false);
    expect(result.rateLimited).toBeFalsy();
    expect(result.error).toBeTruthy();
  });

  it('never throws when the network does', async () => {
    server.use(http.post(RESEND_SEND_URL, () => HttpResponse.error()));
    const { sendEmail } = await freshSendEmail();

    const result = await sendEmail('guest@example.test', message);
    expect(result.ok).toBe(false);
  });

  it('gives up on a request that never comes back', async () => {
    server.use(http.post(RESEND_SEND_URL, () => new Promise<Response>(() => {})));
    const { sendEmail } = await freshSendEmail();
    // The timeout, already expired: fake timers do not reach AbortSignal.timeout.
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(AbortSignal.abort(new DOMException('timed out', 'TimeoutError')));

    try {
      const result = await sendEmail('guest@example.test', message);

      expect(timeout).toHaveBeenCalledWith(8_000);
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/timed out/i);
      // A timed-out POST may have been accepted, so it must not be `rateLimited`
      // (which releases the claim and would mail the guest twice).
      expect(result.rateLimited).toBeFalsy();
    } finally {
      timeout.mockRestore();
    }
  });

  it('sends from a quoted display name, so a restaurant name cannot break the header', async () => {
    const seen = captureSend(() => HttpResponse.json({ id: 're_1' }));
    const { sendEmail } = await freshSendEmail();

    await sendEmail('guest@example.test', { ...message, fromName: 'Tony"s <Pizza>' });

    // RFC 5322 quoted-string: quotes and backslashes escaped.
    expect(seen[0].body.from).toBe('"Tony\\"s <Pizza>" <vip@test.local>');
  });

  it('adds List-Unsubscribe only when there is one to add', async () => {
    const seen = captureSend(() => HttpResponse.json({ id: 're_1' }));
    const { sendEmail } = await freshSendEmail();

    await sendEmail('guest@example.test', message);
    await sendEmail('guest@example.test', {
      ...message,
      listUnsubscribeUrl: 'https://test.local/unsubscribe?token=abc'
    });

    expect(seen[0].body.headers).toBeUndefined();
    expect(seen[1].body.headers).toEqual({
      'List-Unsubscribe': '<https://test.local/unsubscribe?token=abc>'
    });
  });

  it('passes a reply-to through when given one', async () => {
    const seen = captureSend(() => HttpResponse.json({ id: 're_1' }));
    const { sendEmail } = await freshSendEmail();

    await sendEmail('guest@example.test', { ...message, replyTo: 'owner@restaurant.test' });
    expect(seen[0].body.reply_to).toBe('owner@restaurant.test');
  });

  it('does not call out at all when the key is missing', async () => {
    setEnv({ RESEND_API_KEY: '' });
    server.use(
      http.post(RESEND_SEND_URL, () => {
        throw new Error('should not have been called');
      })
    );
    const { sendEmail } = await freshSendEmail();

    const result = await sendEmail('guest@example.test', message);
    expect(result).toEqual({ ok: false, error: 'Email is not configured', skipped: true });
  });
});

describe('isEmailConfigured', () => {
  it('needs both a key and a sender', async () => {
    const { isEmailConfigured } = await freshSendEmail();
    expect(isEmailConfigured()).toBe(true);

    setEnv({ RESEND_API_KEY: '' });
    expect((await freshSendEmail()).isEmailConfigured()).toBe(false);

    setEnv({ RESEND_API_KEY: process.env.RESEND_API_KEY ?? '', EMAIL_FROM: '' });
    expect((await freshSendEmail()).isEmailConfigured()).toBe(false);
  });
});
