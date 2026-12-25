import { and, count, desc, eq } from 'drizzle-orm';
import { guestMatches, offsetOf, PER_PAGE } from '#lib/server/admin-lists.js';
import { db } from '#lib/server/db/index.js';
import { campaign, customer, message } from '#lib/server/db/schema.js';
import { noLongerOwed, sendAgain, type SendAgainRefusal } from '#lib/server/delivery.js';

/**
 * The console's failed sends: messages that never reached their guest and wait for a person.
 * "Send again" goes through `sendAgain`, the normal claim path; a refusal nobody can undo
 * settles the row there, so it leaves this list.
 */

const failed = (restaurantId: string) =>
  and(eq(message.restaurantId, restaurantId), eq(message.status, 'failed'));

/** A page of one restaurant's failed sends, newest first, searched by guest. */
export async function listFailedSends(restaurantId: string, { query = '', page = 1 } = {}) {
  const where = and(failed(restaurantId), guestMatches(query));
  const [rows, [{ total }]] = await Promise.all([
    db()
      .select({
        id: message.id,
        channel: message.channel,
        kind: message.kind,
        recipient: message.recipient,
        error: message.error,
        createdAt: message.createdAt,
        // Set when the provider accepted it and it bounced later.
        sentAt: message.sentAt,
        name: customer.name,
        campaignName: campaign.name,
      })
      .from(message)
      .innerJoin(customer, eq(customer.id, message.customerId))
      .innerJoin(campaign, eq(campaign.id, message.campaignId))
      .where(where)
      .orderBy(desc(message.createdAt), desc(message.id))
      .limit(PER_PAGE)
      .offset(offsetOf(page)),
    db()
      .select({ total: count() })
      .from(message)
      .innerJoin(customer, eq(customer.id, message.customerId))
      .where(where),
  ]);
  return {
    rows: rows.map(({ error, ...row }) => ({ ...row, ...readError(error) })),
    total,
    page,
    perPage: PER_PAGE,
  };
}

/** Failed sends per restaurant, for the console's cards; a restaurant with none is absent. */
export async function failedSendCounts(): Promise<Map<string, number>> {
  const rows = await db()
    .select({ restaurantId: message.restaurantId, failed: count() })
    .from(message)
    .where(eq(message.status, 'failed'))
    .groupBy(message.restaurantId);
  return new Map(rows.map((row) => [row.restaurantId, row.failed]));
}

/** One restaurant's failed sends, for its rail. */
export async function failedSendCount(restaurantId: string): Promise<number> {
  const [{ total }] = await db()
    .select({ total: count() })
    .from(message)
    .where(failed(restaurantId));
  return total;
}

/**
 * Whether "Send again" can help: `safe` may well work this time, `may-duplicate` may already
 * have reached the guest (asked first), `futile` will fail the same way (no button).
 */
export type Retry = 'safe' | 'may-duplicate' | 'futile';

interface Reading {
  /** The error in plain words for the operator. */
  reason: string;
  retry: Retry;
  /** What would help instead, for a send that cannot succeed. */
  next?: string;
}

const NEW_ADDRESS = 'Only a new email address from the guest would help.';
const NEW_NUMBER = 'Only a new mobile number from the guest would help.';

// What the providers and the ledger write, read for an operator. Unmatched text shows as is.
const READINGS: [RegExp, Reading][] = [
  [
    /^bounced: ?permanent/i,
    {
      reason: 'The address does not exist or refuses mail (a hard bounce).',
      retry: 'futile',
      next: NEW_ADDRESS,
    },
  ],
  [/^bounced/i, { reason: 'The inbox turned it away for now (a soft bounce).', retry: 'safe' }],
  [
    /^suppressed/i,
    {
      reason: 'Resend will not mail this address: it bounced or complained before.',
      retry: 'futile',
      next: NEW_ADDRESS,
    },
  ],
  [
    /^complained/i,
    {
      reason: 'The guest marked it as spam.',
      retry: 'futile',
      next: 'Mail them nothing more unless they ask for it.',
    },
  ],
  [
    /(21211|not a valid phone number)/i,
    { reason: 'The number is not a valid phone number.', retry: 'futile', next: NEW_NUMBER },
  ],
  [
    /(21614|not a (valid )?mobile|landline)/i,
    {
      reason: 'The number cannot receive texts, likely a landline.',
      retry: 'futile',
      next: NEW_NUMBER,
    },
  ],
  [
    /(21408|21612|cannot be routed|permission to send)/i,
    { reason: 'Texts cannot reach that number.', retry: 'safe' },
  ],
  [
    // The second is the stale-claim sweep's: a send whose provider call never came back.
    /(timeout|timed out|aborted|no answer from the provider)/i,
    {
      reason: 'The provider did not answer in time. It may have gone out.',
      retry: 'may-duplicate',
    },
  ],
];

/** A row's error for the operator: in plain words, and whether sending again can help. */
export function readError(error: string | null): Reading {
  if (!error) return { reason: 'No reason was recorded.', retry: 'safe' };
  return READINGS.find(([pattern]) => pattern.test(error))?.[1] ?? { reason: error, retry: 'safe' };
}

/** A row's error in plain words for the operator. */
export function plainError(error: string | null): string {
  return readError(error).reason;
}

const REFUSED: Record<SendAgainRefusal, string> = {
  'not-found': 'That send is not in this restaurant’s list.',
  'not-failed': 'That send has already been dealt with. Someone may have sent it again.',
  stopped: 'Its campaign was stopped, so the guest is no longer owed it.',
  paused: 'This restaurant is paused, so nothing goes out. Resume it on the overview first.',
  'opted-out': 'The guest has opted out of this channel since, so they are no longer owed it.',
  'offer-used': 'The guest already used their gift, so the message is no longer owed.',
  'offer-unused': 'The guest has not used their gift, so there is no visit to ask about.',
  'no-review-url': 'This restaurant has no Google review link. Add one on the overview first.',
  'nothing-to-send': 'The gift it carried is gone, so there is nothing to send.',
};

const UNSENT = {
  throttled: 'Not sent: the provider’s rate limit was reached. Try again in a few minutes.',
  unconfigured: 'Not sent: this channel has no provider configured on this deployment.',
  capped: 'Not sent: today’s text limit is reached. Try again tomorrow.',
} as const;

export interface SendAgainReport {
  /** `sent`: out of the list. `failed`: still listed, with the new error. `gone`: no longer owed. */
  result: 'sent' | 'failed' | 'gone';
  message: string;
}

/** "Send again" on one row, said for the operator. The caller has authorised the restaurant. */
export async function sendAgainReport(
  restaurantId: string,
  messageId: string,
  origin: string,
): Promise<SendAgainReport> {
  // Refused before any provider call: a send that cannot succeed would only fail again, and
  // mailing a suppressed or complaining address harms every restaurant's sending.
  const [row] = await db()
    .select({ error: message.error })
    .from(message)
    .where(and(eq(message.id, messageId), failed(restaurantId)))
    .limit(1);
  const reading = row ? readError(row.error) : null;
  if (reading?.retry === 'futile') {
    return { result: 'failed', message: `Not sent: it would fail the same way. ${reading.next}` };
  }
  const outcome = await sendAgain(restaurantId, messageId, origin);
  switch (outcome.status) {
    case 'sent':
      return { result: 'sent', message: 'Sent. It has left the list.' };
    case 'failed':
      return {
        result: 'failed',
        message: `It failed again. ${plainError(outcome.error)}`,
      };
    case 'skipped':
      return {
        result: 'gone',
        message:
          outcome.reason === 'opted-out'
            ? 'The guest has stopped texts, so they are no longer owed it.'
            : outcome.reason === 'undialable'
              ? 'That number cannot be texted, so it was set aside.'
              : 'It is no longer due, so it was set aside.',
      };
    case 'unsent':
      return { result: 'failed', message: UNSENT[outcome.reason] };
    case 'claimed-elsewhere':
      return { result: 'failed', message: 'Someone is sending it right now. Check again shortly.' };
    case 'refused':
      return {
        result: noLongerOwed(outcome.reason) ? 'gone' : 'failed',
        message: REFUSED[outcome.reason],
      };
  }
}
