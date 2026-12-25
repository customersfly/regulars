import { sendsEmail } from '#lib/sms.js';
import { listGifts } from '#lib/server/campaigns.js';
import type { Channels, Restaurant } from '#lib/server/db/schema.js';
import { isEmailConfigured, sendEmail } from '#lib/server/email/send.js';
import { compose, SAMPLE_GUEST } from '#lib/server/messages.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';

/**
 * "Send me a test" in the campaign composer: the email as it stands on screen, mailed to the
 * person signed in. Not a guest send, so no `message` row and no offer: the gift is shown with
 * a sample link that opens nothing. Capped per restaurant, since every restaurant shares the
 * sending domain.
 */

export const TESTS_PER_DAY = 20;

/** The token in a test's gift link: no offer has it, so the link opens "this gift link doesn't work". */
export const SAMPLE_TOKEN = 'sample';

export type TestSendRefusal =
  | 'text-only'
  | 'incomplete'
  | 'unconfigured'
  | 'gift-retired'
  | 'limit'
  | 'failed';

export const TEST_SEND_MESSAGES: Record<TestSendRefusal, string> = {
  'text-only': 'A test goes by email, and this campaign sends texts only. Add email to test it.',
  incomplete: 'Write a subject and the email first, then send yourself a test.',
  unconfigured: 'Email is not set up on this site yet, so a test cannot go out.',
  'gift-retired':
    'The gift on this campaign has been retired. Choose another, then send yourself a test.',
  limit: `That is ${TESTS_PER_DAY} tests today for this restaurant. You can send more tomorrow.`,
  failed: 'The test did not go out. Try again in a minute.',
};

export async function sendTestEmail(
  r: Restaurant,
  draft: { channels: Channels; subject: string; body: string; templateId: string },
  to: string,
  origin: string,
): Promise<{ status: 'sent' } | { status: 'refused'; reason: TestSendRefusal }> {
  if (!sendsEmail(draft.channels)) return { status: 'refused', reason: 'text-only' };
  const subject = draft.subject.trim();
  const body = draft.body.replace(/\r\n?/g, '\n').trim();
  if (!subject || !body) return { status: 'refused', reason: 'incomplete' };
  if (!isEmailConfigured()) return { status: 'refused', reason: 'unconfigured' };
  const gift = draft.templateId
    ? (await listGifts(r.id, null)).find((g) => g.id === draft.templateId)
    : undefined;
  if (draft.templateId && !gift) return { status: 'refused', reason: 'gift-retired' };
  if (!(await consumeRateLimit(`test-send:${r.id}`, TESTS_PER_DAY, 86_400))) {
    return { status: 'refused', reason: 'limit' };
  }
  const email = compose(
    {
      kind: 'broadcast',
      copy: { subject, body, smsBody: '' },
      offer: gift ? { token: SAMPLE_TOKEN, gift } : null,
    },
    r,
    SAMPLE_GUEST,
    origin,
  ).email();
  // No List-Unsubscribe: the one reading it is not on the list.
  const sent = await sendEmail({
    ...email,
    headers: undefined,
    to,
    subject: `Test: ${email.subject}`,
  });
  return sent.status === 'sent' ? { status: 'sent' } : { status: 'refused', reason: 'failed' };
}
