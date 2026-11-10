import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { setEnv } from '../../../tests/support/env';
import { interceptRequests, RESEND_SEND_URL, server } from '../../../tests/support/msw';

// The adapter against a fake Resend. setup.ts mocks this module for the rest
// of the suite; `importActual` reaches the real one. It reads env on every
// send and caches its client per API key, so cases vary the key with `setEnv`.
interceptRequests();

const { isEmailConfigured, sendEmail } =
  await vi.importActual<typeof import('./resend')>('./resend');

const message = { subject: 'Your table', html: '<p>Hello</p>', text: 'Hello' };

/** Captures the request Resend would have received. */
function captureSend(respond: () => Response) {
  const seen: (Record<string, unknown> & { auth: string | null })[] = [];
  server.use(
    http.post(RESEND_SEND_URL, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      seen.push({ ...body, auth: request.headers.get('authorization') });
      return respond();
    })
  );
  return seen;
}

describe('sendEmail', () => {
  it('returns the provider id, sending from a quoted name with the reply-to and List-Unsubscribe', async () => {
    const seen = captureSend(() => HttpResponse.json({ id: 're_12345' }));

    const result = await sendEmail('guest@example.test', {
      ...message,
      fromName: 'Tony"s <Pizza>',
      replyTo: 'owner@restaurant.test',
      listUnsubscribeUrl: 'https://test.local/unsubscribe?token=abc'
    });

    expect(result).toEqual({ ok: true, id: 're_12345' });
    // RFC 5322 quoted-string, so a restaurant name cannot break the header.
    expect(seen[0].from).toBe('"Tony\\"s <Pizza>" <vip@test.local>');
    expect(seen[0].reply_to ?? seen[0].replyTo).toBe('owner@restaurant.test');
    // Never List-Unsubscribe-Post: docs/decisions.md, "`List-Unsubscribe` yes, `List-Unsubscribe-Post` no".
    expect(seen[0].headers).toEqual({
      'List-Unsubscribe': '<https://test.local/unsubscribe?token=abc>'
    });
  });

  it('adds no List-Unsubscribe header to mail with no unsubscribe link', async () => {
    // Sign-in codes and alerts carry none; always sending it would say `<undefined>`.
    const seen = captureSend(() => HttpResponse.json({ id: 're_1' }));

    await sendEmail('owner@restaurant.test', message);
    expect(seen[0].headers).toBeUndefined();
  });

  it('sends with the key as it stands, not the one its cached client was built with', async () => {
    const seen = captureSend(() => HttpResponse.json({ id: 're_1' }));

    await sendEmail('guest@example.test', message);
    setEnv({ RESEND_API_KEY: 're_test_rotated_key' });
    await sendEmail('guest@example.test', message);

    expect(seen[0].auth).toBe(`Bearer ${process.env.RESEND_API_KEY}`);
    expect(seen[1].auth).toBe('Bearer re_test_rotated_key');
  });

  it.each(['rate_limit_exceeded', 'daily_quota_exceeded', 'monthly_quota_exceeded'])(
    'flags a 429 %s as worth retrying',
    async (name) => {
      // f1573543: nothing was sent, so the caller gives the claim back.
      captureSend(() => HttpResponse.json({ name, message: 'slow down' }, { status: 429 }));

      const result = await sendEmail('guest@example.test', message);
      expect(result.ok).toBe(false);
      expect(result.rateLimited).toBe(true);
    }
  );

  it('fails an ordinary rejection, or a dropped connection, without flagging a retry', async () => {
    captureSend(() =>
      HttpResponse.json({ name: 'validation_error', message: 'invalid to' }, { status: 422 })
    );
    const rejected = await sendEmail('nope', message);
    expect(rejected).toMatchObject({ ok: false, error: expect.any(String) });
    expect(rejected.rateLimited).toBeFalsy();

    server.use(http.post(RESEND_SEND_URL, () => HttpResponse.error()));
    const dropped = await sendEmail('guest@example.test', message);
    expect(dropped.ok).toBe(false);
    expect(dropped.rateLimited).toBeFalsy();
  });

  it('gives up on a request that never comes back, without flagging a retry', async () => {
    // 533ebaa8. A timed-out POST may have been accepted, so it must not be
    // `rateLimited`, which releases the claim and would mail the guest twice.
    server.use(http.post(RESEND_SEND_URL, () => new Promise<Response>(() => {})));

    vi.useFakeTimers();
    try {
      const pending = sendEmail('guest@example.test', message);
      await vi.advanceTimersByTimeAsync(8_000);
      const result = await pending;

      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/timed out/i);
      expect(result.rateLimited).toBeFalsy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('mails only the fenced domain when SEND_ONLY_TO is set, and reaches Resend for nobody else', async () => {
    // A preview holds the live key over a copy of production's guests.
    const seen = captureSend(() => HttpResponse.json({ id: 're_1' }));
    setEnv({ SEND_ONLY_TO: '@house.test' });

    // A guest, a lookalike domain, and a list with one outsider in it.
    for (const to of [
      'guest@example.test',
      'guest@house.test.example.test',
      ['team@house.test', 'guest@example.test']
    ]) {
      expect(await sendEmail(to, message)).toEqual({
        ok: false,
        error: expect.stringContaining('@house.test')
      });
    }
    expect(seen).toEqual([]);

    expect(await sendEmail('Team@House.test', message)).toEqual({ ok: true, id: 're_1' });
  });

  it('skips without calling out when the key or the sender is missing', async () => {
    server.use(
      http.post(RESEND_SEND_URL, () => {
        throw new Error('should not have been called');
      })
    );
    expect(isEmailConfigured()).toBe(true);

    for (const missing of ['RESEND_API_KEY', 'EMAIL_FROM']) {
      setEnv({ RESEND_API_KEY: process.env.RESEND_API_KEY ?? '', EMAIL_FROM: 'vip@test.local' });
      setEnv({ [missing]: '' });
      expect(isEmailConfigured(), missing).toBe(false);
      expect(await sendEmail('guest@example.test', message), missing).toEqual({
        ok: false,
        error: 'Email is not configured',
        skipped: true
      });
    }
  });
});
