import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESEND_SEND_URL, server } from '../../../tests/support/msw';

/**
 * `$env/dynamic/private` is a virtual module the SvelteKit plugin builds, so
 * `vi.stubEnv` cannot reach it — the values are already captured by the time
 * this module reads them. Mocking it outright gives the unconfigured cases a
 * handle they can actually turn.
 */
const env: Record<string, string> = {
  RESEND_API_KEY: process.env.RESEND_API_KEY ?? '',
  EMAIL_FROM: process.env.EMAIL_FROM ?? ''
};
vi.mock('$env/dynamic/private', () => ({ env }));

/**
 * The adapter itself, against a fake Resend rather than a mocked module —
 * because what is under test *is* the request we build and the response we
 * map. Flow tests mock this module instead; see tests/support/providers.ts.
 *
 * The module caches its client and reads env at construction, so every test
 * re-imports through `vi.resetModules()`.
 */
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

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
  beforeEach(() => {
    env.RESEND_API_KEY = process.env.RESEND_API_KEY ?? '';
    env.EMAIL_FROM = process.env.EMAIL_FROM ?? '';
  });

  it('returns the provider id on success', async () => {
    captureSend(() => HttpResponse.json({ id: 're_12345' }));
    const { sendEmail } = await freshSendEmail();

    expect(await sendEmail('guest@example.test', message)).toEqual({ ok: true, id: 're_12345' });
  });

  it.each(['rate_limit_exceeded', 'daily_quota_exceeded', 'monthly_quota_exceeded'])(
    'flags %s as worth retrying',
    async (name) => {
      // Nothing was sent, so the caller gives the claim back rather than
      // settling a failure that would drop the recipient permanently.
      captureSend(() => HttpResponse.json({ name, message: 'slow down' }, { status: 429 }));
      const { sendEmail } = await freshSendEmail();

      const result = await sendEmail('guest@example.test', message);
      expect(result.ok).toBe(false);
      expect(result.rateLimited).toBe(true);
    }
  );

  it('does not flag an ordinary rejection as retryable', async () => {
    // A bad address must settle as failed, or the sender loops on it forever.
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
    // Callers treat a failed send as non-fatal and keep the guest's page
    // moving; an exception here would take the signup down with it.
    server.use(http.post(RESEND_SEND_URL, () => HttpResponse.error()));
    const { sendEmail } = await freshSendEmail();

    const result = await sendEmail('guest@example.test', message);
    expect(result.ok).toBe(false);
  });

  it('gives up on a request that never comes back', async () => {
    // Every guest-facing send sits inside a request somebody is waiting on —
    // the signup form, the sign-in code, and the staff member's confirm at the
    // counter, whose redemption is already committed by the time this runs. A
    // Resend that accepts the connection and never answers would hold that
    // response open until the platform killed it, and the caller would show an
    // error for a write that succeeded.
    server.use(http.post(RESEND_SEND_URL, () => new Promise<Response>(() => {})));
    const { sendEmail } = await freshSendEmail();

    vi.useFakeTimers();
    try {
      const pending = sendEmail('guest@example.test', message);
      await vi.advanceTimersByTimeAsync(8_000);
      const result = await pending;

      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/timed out/i);
      // The load-bearing half. `rateLimited` means "nothing was sent, the
      // recipient is still owed this", and callers act on it by releasing the
      // claim. A timed-out POST may well have been accepted, so claiming that
      // here would mail the guest twice; it settles `failed` instead.
      expect(result.rateLimited).toBeFalsy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends from a quoted display name, so a restaurant name cannot break the header', async () => {
    const seen = captureSend(() => HttpResponse.json({ id: 're_1' }));
    const { sendEmail } = await freshSendEmail();

    await sendEmail('guest@example.test', { ...message, fromName: 'Tony"s <Pizza>' });

    // RFC 5322 quoted-string: quotes and backslashes escaped, so the address
    // cannot be terminated early.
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
    expect(seen[0].body.reply_to ?? seen[0].body.replyTo).toBe('owner@restaurant.test');
  });

  it('does not call out at all when the key is missing', async () => {
    // The unconfigured case has to short-circuit: previews run without a key,
    // and a request that cannot succeed should not be made.
    env.RESEND_API_KEY = '';
    server.use(
      http.post(RESEND_SEND_URL, () => {
        throw new Error('should not have been called');
      })
    );
    const { sendEmail } = await freshSendEmail();

    const result = await sendEmail('guest@example.test', message);
    expect(result).toEqual({ ok: false, error: 'Email is not configured' });
  });
});

describe('isEmailConfigured', () => {
  beforeEach(() => {
    env.RESEND_API_KEY = process.env.RESEND_API_KEY ?? '';
    env.EMAIL_FROM = process.env.EMAIL_FROM ?? '';
  });

  it('needs both a key and a sender', async () => {
    const { isEmailConfigured } = await freshSendEmail();
    expect(isEmailConfigured()).toBe(true);

    env.RESEND_API_KEY = '';
    expect((await freshSendEmail()).isEmailConfigured()).toBe(false);

    env.RESEND_API_KEY = process.env.RESEND_API_KEY ?? '';
    env.EMAIL_FROM = '';
    expect((await freshSendEmail()).isEmailConfigured()).toBe(false);
  });
});
