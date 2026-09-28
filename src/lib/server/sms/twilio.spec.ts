import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setEnv } from '../../../tests/support/env';
import { interceptRequests, server, TWILIO_SEND_URL } from '../../../tests/support/msw';

/**
 * The Twilio adapter against a fake Twilio. `configure` sets every variable
 * the adapter reads, so the .env.test baseline never decides a case.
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

interceptRequests();

// setup.ts mocks this module for the rest of the suite; `importActual`
// reaches the real one, which reads env on every call.
const { isSmsConfigured, sendSms, SMS_ERROR_OPTED_OUT } =
  await vi.importActual<typeof import('./twilio')>('./twilio');

const TO = '+12125550100';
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

const accepted = () => HttpResponse.json({ sid: 'SM123', status: 'queued' });

describe('sendSms', () => {
  beforeEach(() => configure());

  it('returns the message sid, authenticating with the API key rather than the account', async () => {
    const seen = captureSend(accepted);

    expect(await sendSms(TO, message)).toEqual({ ok: true, sid: 'SM123', status: 'queued' });
    // The account sid goes in the URL; the key pair goes in the header.
    const key = btoa('SKtest0000000000000000000000000000:test-twilio-api-key-secret');
    expect(seen[0].auth).toBe(`Basic ${key}`);
    expect(seen[0].accountSid).toBe('ACtest0000000000000000000000000000');
    expect(seen[0].form.get('To')).toBe(TO);
    expect(seen[0].form.get('Body')).toBe(message.body);
  });

  it('surfaces 21610 so the caller can cache the opt-out', async () => {
    // 4dacfc41: 21610 is Twilio telling us the guest replied STOP.
    captureSend(() =>
      HttpResponse.json({ code: 21610, message: 'unsubscribed recipient' }, { status: 400 })
    );

    const result = await sendSms(TO, message);
    expect(result).toMatchObject({ ok: false, code: SMS_ERROR_OPTED_OUT });
  });

  it('fails any other rejection, JSON or not, without flagging a throttle', async () => {
    captureSend(() => HttpResponse.json({ code: 21211, message: 'invalid To' }, { status: 400 }));
    const invalid = await sendSms(TO, message);
    expect(invalid).toMatchObject({ ok: false, code: 21211, error: 'invalid To' });
    expect(invalid.ok === false && invalid.rateLimited).toBeFalsy();

    captureSend(() => new HttpResponse('<html>gateway</html>', { status: 502 }));
    const gateway = await sendSms(TO, message);
    expect(gateway.ok === false && gateway.error).toContain('502');
    expect(gateway.ok === false && gateway.rateLimited).toBeFalsy();
  });

  it('never throws when the network does', async () => {
    server.use(http.post(TWILIO_SEND_URL, () => HttpResponse.error()));

    expect((await sendSms(TO, message)).ok).toBe(false);
  });
});

describe('isSmsConfigured', () => {
  beforeEach(() => configure());

  // An account, a key pair and somewhere to send from; either sender will do.
  const TRUTH: [string, Record<string, string>, 'MessagingServiceSid' | 'From' | null][] = [
    [
      'sends through the Messaging Service, which carries STOP handling, over a number',
      {},
      'MessagingServiceSid'
    ],
    // Twilio's test credentials reject MessagingServiceSid outright.
    [
      'falls back to a bare From number when there is no service',
      { TWILIO_MESSAGING_SERVICE_SID: '', TWILIO_FROM_NUMBER: '+15005550006' },
      'From'
    ],
    [
      'skips without calling out when the key secret is missing',
      { TWILIO_API_KEY_SECRET: '' },
      null
    ],
    [
      'skips without calling out when there is no sender at all',
      { TWILIO_MESSAGING_SERVICE_SID: '', TWILIO_FROM_NUMBER: '' },
      null
    ]
  ];

  it.each(TRUTH)('%s', async (_, over, sender) => {
    configure(over);
    const seen = captureSend(accepted);

    const result = await sendSms(TO, message);
    expect(isSmsConfigured()).toBe(sender !== null);
    if (sender === null) {
      expect(result).toMatchObject({ ok: false, skipped: true });
      expect(seen).toEqual([]);
      return;
    }
    expect(result.ok).toBe(true);
    const other = sender === 'From' ? 'MessagingServiceSid' : 'From';
    expect(seen[0].form.get(sender)).toBeTruthy();
    expect(seen[0].form.get(other)).toBeNull();
  });
});
