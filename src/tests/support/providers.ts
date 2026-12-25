import { vi } from 'vitest';
import type { Email, EmailOutcome } from '#lib/server/email/send.js';
import type { SmsOutcome } from '#lib/server/sms/send.js';

/**
 * Doubles for the two send primitives, installed in setup.ts. Each records its calls and
 * answers 'sent'; a spec programs another outcome with `mockResolvedValueOnce`.
 */

function doubles() {
  let sent = 0;
  return {
    email: {
      sendEmail: vi.fn(async (_email: Email): Promise<EmailOutcome> => {
        sent += 1;
        return { status: 'sent', id: `email-${sent}` };
      }),
      isEmailConfigured: vi.fn(() => true),
    },
    sms: {
      sendSms: vi.fn(async (_to: string, _body: string): Promise<SmsOutcome> => {
        sent += 1;
        return { status: 'sent', id: `sms-${sent}` };
      }),
      isSmsConfigured: vi.fn(() => true),
    },
  };
}

export type EmailDouble = ReturnType<typeof doubles>['email'];
export type SmsDouble = ReturnType<typeof doubles>['sms'];

// On globalThis so a re-run of a mock factory hands back the same spies.
const DOUBLES = Symbol.for('regulars.tests.providers');

export function providers(): ReturnType<typeof doubles> {
  const cache = globalThis as { [DOUBLES]?: ReturnType<typeof doubles> };
  cache[DOUBLES] ??= doubles();
  return cache[DOUBLES];
}

/** Clears the recorded calls and programmed outcomes, back to the defaults above. */
export function resetProviders(): void {
  const { email, sms } = providers();
  for (const spy of [email.sendEmail, email.isEmailConfigured, sms.sendSms, sms.isSmsConfigured]) {
    spy.mockReset();
  }
}

/** The text of every email sent to `to`, oldest first. */
export function emailsTo(to: string): Email[] {
  return providers()
    .email.sendEmail.mock.calls.map(([email]) => email)
    .filter((email) => [email.to].flat().includes(to));
}
