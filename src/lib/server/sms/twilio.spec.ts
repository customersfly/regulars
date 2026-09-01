import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEnv } from '../../../tests/support/env';
import { server, TWILIO_SEND_URL } from '../../../tests/support/msw';

/**
 * The Twilio adapter against a fake Twilio. Same reasoning as resend.spec.ts:
 * the request shape and the error mapping *are* the subject here.
 *
 * Configuration is varied through the suite-wide env mock (see
 * tests/support/env.ts). `configure` sets every variable the adapter reads,
 * so the .env.test baseline never decides a case: `''` is how a variable is
 * turned off, which is also what the adapter treats as unconfigured.
 */
function configure(over: Record<string, string> = {}) {
  setEnv({
    TWILIO_ACCOUNT_SID: 'ACtest0000000000000000000000000000',
    TWILIO_API_KEY_SID: 'SKtest0000000000000000000000000000',
    TWILIO_API_KEY_SECRET: 'test-twilio-api-key-secret',
    TWILIO_MESSAGING_SERVICE_SID: 'MGtest0000000000000000000000000000',
    TWILIO_FROM_NUMBER: '',
    ...over
  });
}

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

async function freshTwilio() {
  vi.resetModules();
  return import('./twilio');
}

const message = { body: 'Testaurant VIP: Code T-ABC234 https://x.test Reply STOP to opt out' };

/** Captures the form Twilio would have received. */
function captureSend(respond: () => Response) {
  const seen: { form: URLSearchParams; auth: string | null; accountSid: string }[] = [];
  server.use(
    http.post(TWILIO_SEND_URL, async ({ request, params }) => {
      seen.push({
        form: new URLSearchParams(await request.text()),
        auth: request.headers.get('authorization'),
        accountSid: String(params.accountSid)
      });
      return respond();
    })
  );
  return seen;
}

describe('sendSms', () => {
  beforeEach(() => configure());

  it('returns the message sid on success', async () => {
    captureSend(() => HttpResponse.json({ sid: 'SM123', status: 'queued' }));
    const { sendSms } = await freshTwilio();

    expect(await sendSms('+12125550100', message)).toEqual({
      ok: true,
      sid: 'SM123',
      status: 'queued'
    });
  });

  it('surfaces the STOP code so the caller can cache the opt-out', async () => {
    // 21610 is Twilio telling us the guest replied STOP. Twilio enforces the
    // block itself; we cache it only to stop paying for rejected calls.
    captureSend(() =>
      HttpResponse.json({ code: 21610, message: 'unsubscribed recipient' }, { status: 400 })
    );
    const { sendSms, SMS_ERROR_OPTED_OUT } = await freshTwilio();

    const result = await sendSms('+12125550100', message);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.code).toBe(SMS_ERROR_OPTED_OUT);
  });

  it('reports the status when the error body is not JSON', async () => {
    captureSend(() => new HttpResponse('<html>gateway</html>', { status: 502 }));
    const { sendSms } = await freshTwilio();

    const result = await sendSms('+12125550100', message);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toContain('502');
  });

  it('treats a 200 with no sid as a failure', async () => {
    // Success is a message we can look up later, not merely a response.
    captureSend(() => HttpResponse.json({ status: 'queued' }));
    const { sendSms } = await freshTwilio();

    expect((await sendSms('+12125550100', message)).ok).toBe(false);
  });

  it('never throws when the network does', async () => {
    server.use(http.post(TWILIO_SEND_URL, () => HttpResponse.error()));
    const { sendSms } = await freshTwilio();

    expect((await sendSms('+12125550100', message)).ok).toBe(false);
  });

  it('times every call that was made, including the ones that failed', async () => {
    // The duration exists to settle whether Twilio is fast enough for the
    // drain's text-only batch of 100 to fit inside its deadline, and the calls
    // that would say otherwise are the slow ones. Logging only successes would
    // censor exactly the tail worth measuring — a record that could confirm the
    // batch size and never contradict it.
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const timings = () => log.mock.calls.map(String).filter((l) => l.includes('took'));

    server.use(
      http.post(TWILIO_SEND_URL, () => HttpResponse.json({ sid: 'SM1', status: 'queued' }))
    );
    await (await freshTwilio()).sendSms('+12125550100', message);
    expect(timings()).toHaveLength(1);

    // A Twilio-side rejection.
    server.use(
      http.post(TWILIO_SEND_URL, () => HttpResponse.json({ code: 21610 }, { status: 400 }))
    );
    await (await freshTwilio()).sendSms('+12125550100', message);
    expect(timings()).toHaveLength(2);

    // And the network giving out, which is the shape a timeout takes.
    server.use(http.post(TWILIO_SEND_URL, () => HttpResponse.error()));
    await (await freshTwilio()).sendSms('+12125550100', message);
    expect(timings()).toHaveLength(3);

    log.mockRestore();
  });

  it('does not time a call it never made', async () => {
    // The unconfigured guards return before the request, so there is no
    // duration to report and reporting one would poison the sample with zeros.
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    configure({ TWILIO_ACCOUNT_SID: '' });
    await (await freshTwilio()).sendSms('+12125550100', message);
    expect(log.mock.calls.map(String).filter((l) => l.includes('took'))).toEqual([]);
    log.mockRestore();
  });

  it('authenticates with the API key, not the account sid', async () => {
    // The account sid goes in the URL; the key pair goes in the header. Mixing
    // them up produces a 401 that looks like a credentials problem.
    const seen = captureSend(() => HttpResponse.json({ sid: 'SM1', status: 'queued' }));
    const { sendSms } = await freshTwilio();
    await sendSms('+12125550100', message);

    const expected = btoa('SKtest0000000000000000000000000000:test-twilio-api-key-secret');
    expect(seen[0].auth).toBe(`Basic ${expected}`);
    expect(seen[0].accountSid).toBe('ACtest0000000000000000000000000000');
  });

  it('prefers the Messaging Service, which carries STOP handling', async () => {
    const seen = captureSend(() => HttpResponse.json({ sid: 'SM1', status: 'queued' }));
    const { sendSms } = await freshTwilio();
    await sendSms('+12125550100', message);

    expect(seen[0].form.get('MessagingServiceSid')).toBe('MGtest0000000000000000000000000000');
    expect(seen[0].form.get('From')).toBeNull();
    expect(seen[0].form.get('To')).toBe('+12125550100');
    expect(seen[0].form.get('Body')).toBe(message.body);
  });

  it('falls back to a bare From number when no service is set', async () => {
    // Twilio's test credentials reject MessagingServiceSid outright.
    configure({ TWILIO_MESSAGING_SERVICE_SID: '', TWILIO_FROM_NUMBER: '+15005550006' });
    const seen = captureSend(() => HttpResponse.json({ sid: 'SM1', status: 'queued' }));
    const { sendSms } = await freshTwilio();
    await sendSms('+12125550100', message);

    expect(seen[0].form.get('From')).toBe('+15005550006');
    expect(seen[0].form.get('MessagingServiceSid')).toBeNull();
  });

  it('does not call out at all when Twilio is not configured', async () => {
    // Previews and most local dev run with SMS switched off; a request that
    // cannot succeed must not be made, and must not burn spend budget.
    configure({ TWILIO_ACCOUNT_SID: '' });
    server.use(
      http.post(TWILIO_SEND_URL, () => {
        throw new Error('should not have been called');
      })
    );
    const { sendSms } = await freshTwilio();

    const result = await sendSms('+12125550100', message);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.skipped).toBe(true);
  });

  it('skips rather than fails when there is no sender at all', async () => {
    configure({ TWILIO_MESSAGING_SERVICE_SID: '', TWILIO_FROM_NUMBER: '' });
    server.use(
      http.post(TWILIO_SEND_URL, () => {
        throw new Error('should not have been called');
      })
    );
    const { sendSms } = await freshTwilio();

    const result = await sendSms('+12125550100', message);
    expect(result.ok === false && result.skipped).toBe(true);
  });
});

describe('isSmsConfigured', () => {
  beforeEach(() => configure());

  it('needs an account, a key pair, and somewhere to send from', async () => {
    expect((await freshTwilio()).isSmsConfigured()).toBe(true);

    configure({ TWILIO_API_KEY_SECRET: '' });
    expect((await freshTwilio()).isSmsConfigured()).toBe(false);

    configure({ TWILIO_MESSAGING_SERVICE_SID: '', TWILIO_FROM_NUMBER: '' });
    expect((await freshTwilio()).isSmsConfigured()).toBe(false);

    // Either sender is enough.
    configure({ TWILIO_MESSAGING_SERVICE_SID: '', TWILIO_FROM_NUMBER: '+15005550006' });
    expect((await freshTwilio()).isSmsConfigured()).toBe(true);
  });
});
