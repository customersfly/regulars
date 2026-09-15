import { vi } from 'vitest';

// Mocks for the email and SMS adapters, registered once for the whole `server`
// project in ./server-mocks.ts; specs must not register their own copies. The
// real adapters are tested against msw in the `isolated` project.

// One instance each per worker, behind global symbols: the mock factories can
// be re-run by the runtime, and every re-run must hand back the same spies.
const EMAIL = Symbol.for('customersfly.tests.emailMock');
const SMS = Symbol.for('customersfly.tests.smsMock');

interface Singletons {
  [EMAIL]?: ReturnType<typeof buildEmailMock>;
  [SMS]?: ReturnType<typeof buildSmsMock>;
}

function buildEmailMock() {
  return {
    isEmailConfigured: vi.fn(() => true),
    sendEmail: vi.fn(async () => ({ ok: true as const, id: `re_${crypto.randomUUID()}` }))
  };
}

function buildSmsMock() {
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

export function emailMock() {
  const cache = globalThis as Singletons;
  return (cache[EMAIL] ??= buildEmailMock());
}

export function smsMock() {
  const cache = globalThis as Singletons;
  return (cache[SMS] ??= buildSmsMock());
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

/**
 * Clears recorded calls and restores the default success behaviour.
 * `vi.clearAllMocks()` keeps implementations, so call this in `beforeEach` instead.
 */
export async function resetProviders(): Promise<void> {
  // `mockImplementation`, not `mockResolvedValue`: the latter evaluates the id
  // once, so every send in a test would share one provider handle.
  const email = await emailSpy();
  if (vi.isMockFunction(email.sendEmail)) {
    email.sendEmail.mockReset().mockImplementation(async () => ({
      ok: true,
      id: `re_${crypto.randomUUID()}`
    }));
    email.isEmailConfigured.mockReset().mockReturnValue(true);
  }

  const sms = await smsSpy();
  if (vi.isMockFunction(sms.sendSms)) {
    sms.sendSms.mockReset().mockImplementation(async () => ({
      ok: true,
      sid: `SM${crypto.randomUUID().replaceAll('-', '')}`,
      status: 'queued'
    }));
    sms.isSmsConfigured.mockReset().mockReturnValue(true);
  }
}
