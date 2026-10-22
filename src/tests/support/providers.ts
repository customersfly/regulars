import { vi } from 'vitest';

// Mocks for the email and SMS adapters, registered once for the whole suite in
// ./setup.ts; specs must not register their own copies. The adapter specs
// reach the real modules with `vi.importActual` and run them against msw.

// One instance each per worker, behind global symbols: the mock factories can
// be re-run by the runtime, and every re-run must hand back the same spies.
const EMAIL = Symbol.for('customersfly.tests.emailMock');
const SMS = Symbol.for('customersfly.tests.smsMock');

interface Singletons {
  [EMAIL]?: ReturnType<typeof buildEmailMock>;
  [SMS]?: ReturnType<typeof buildSmsMock>;
}

// The default success, a fresh provider handle per send. A function rather than
// `mockResolvedValue`, which evaluates the id once and shares it between sends.
const emailSent = async () => ({ ok: true as const, id: `re_${crypto.randomUUID()}` });
const smsSent = async () => ({
  ok: true as const,
  sid: `SM${crypto.randomUUID().replaceAll('-', '')}`,
  status: 'queued'
});

function buildEmailMock() {
  return { isEmailConfigured: vi.fn(() => true), sendEmail: vi.fn(emailSent) };
}

function buildSmsMock() {
  return {
    isSmsConfigured: vi.fn(() => true),
    sendSms: vi.fn(smsSent),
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
  const mod = await import('#lib/server/email/resend.js');
  return vi.mocked(mod);
}

export async function smsSpy() {
  const mod = await import('#lib/server/sms/twilio.js');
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
  const email = await emailSpy();
  if (vi.isMockFunction(email.sendEmail)) {
    email.sendEmail.mockReset().mockImplementation(emailSent);
    email.isEmailConfigured.mockReset().mockReturnValue(true);
  }

  const sms = await smsSpy();
  if (vi.isMockFunction(sms.sendSms)) {
    sms.sendSms.mockReset().mockImplementation(smsSent);
    sms.isSmsConfigured.mockReset().mockReturnValue(true);
  }
}

// Provider answers the sending specs program, spelled once. Each is what the
// adapter returns for that case, so `mockResolvedValue(EMAIL_THROTTLED)` reads
// as the situation rather than as its fields.

/** Resend declining on our own limits: nothing was sent. */
export const EMAIL_THROTTLED = {
  ok: false,
  rateLimited: true,
  error: 'rate_limit_exceeded'
} as const;

/** Twilio's 21610: the guest replied STOP. The call was billed. */
export const SMS_STOP = {
  ok: false,
  error: 'Attempt to send to unsubscribed recipient',
  code: 21610
} as const;

/** Twilio's 20429: declined on its own limits, nothing billed. */
export const SMS_THROTTLED = {
  ok: false,
  error: 'Too many requests',
  code: 20429,
  rateLimited: true
} as const;

/** The last email handed to Resend: its address and the rendered message. */
export async function lastEmail() {
  const { sendEmail } = await emailSpy();
  const call = sendEmail.mock.calls.at(-1);
  if (!call) throw new Error('lastEmail: nothing was emailed');
  return { to: call[0], ...call[1] };
}

/** The last text handed to Twilio: the number dialled and the body. */
export async function lastSms() {
  const { sendSms } = await smsSpy();
  const call = sendSms.mock.calls.at(-1);
  if (!call) throw new Error('lastSms: nothing was texted');
  return { to: call[0], ...call[1] };
}
