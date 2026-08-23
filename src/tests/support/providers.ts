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
 * flag) is tested for real against msw in resend.spec.ts and twilio.spec.ts —
 * they run in the `isolated` project, where nothing mocks them.
 *
 * Registered once for the whole `server` project in ./server-mocks.ts; specs
 * must not register their own copies (the comment there says why).
 */

// One instance each per worker, behind global symbols like the PGlite in
// ./db.ts: the mock factories can be re-run by the runtime (module-registry
// invalidation between files, `vi.resetModules` in the isolated project), and
// every re-run must hand back the same spies — an app module that captured
// last epoch's `sendEmail` and a spec reading this epoch's would otherwise
// watch two different call logs.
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
 * Clears recorded calls *and* restores the default success behaviour.
 *
 * `vi.clearAllMocks()` only does the first half — an implementation set with
 * `mockResolvedValue` in one test survives into the next, so a test that made
 * one send fail silently makes every later send fail too. Call this in
 * `beforeEach` instead.
 */
export async function resetProviders(): Promise<void> {
  // Only whichever modules this spec file actually mocked — most mock email
  // alone, and resetting a real function would throw.
  // `mockImplementation`, not `mockResolvedValue`: the latter evaluates the id
  // once, so every send in a test would come back with the same provider
  // handle — and a test asserting that two sends produced two distinct
  // `providerId`s would pass or fail for a reason of the harness's making.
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
