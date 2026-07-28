import { vi } from 'vitest';

/**
 * Stand-ins for the two things that talk to the outside world.
 *
 * Flow tests mock these modules rather than intercepting HTTP: what they are
 * checking is our own ledger — who got claimed, what got settled, whose claim
 * came back — and a module mock lets one call in a batch return a rate limit
 * while the rest succeed, which is awkward to arrange over the wire.
 *
 * The adapters' own behaviour (error mapping, auth headers, the `rateLimited`
 * flag) is tested for real against msw in resend.spec.ts and twilio.spec.ts.
 *
 * Used as:
 *   vi.mock('$lib/server/email/resend', async () =>
 *     (await import('../../tests/support/providers')).emailMock());
 */

export function emailMock() {
  return {
    isEmailConfigured: vi.fn(() => true),
    sendEmail: vi.fn(async () => ({ ok: true as const, id: `re_${crypto.randomUUID()}` }))
  };
}

export function smsMock() {
  return {
    isSmsConfigured: vi.fn(() => true),
    sendSms: vi.fn(async () => ({
      ok: true as const,
      sid: `SM${crypto.randomUUID().replaceAll('-', '')}`,
      status: 'queued'
    })),
    SMS_ERROR_OPTED_OUT: 21610
  };
}

/** The mocked email module, typed so specs can assert on and re-program it. */
export async function emailSpy() {
  const mod = await import('$lib/server/email/resend');
  return vi.mocked(mod);
}

export async function smsSpy() {
  const mod = await import('$lib/server/sms/twilio');
  return vi.mocked(mod);
}

/** Every address `sendEmail` was called with, in order. */
export async function sentTo(): Promise<string[]> {
  const { sendEmail } = await emailSpy();
  return sendEmail.mock.calls.map((call) => String(call[0]));
}
