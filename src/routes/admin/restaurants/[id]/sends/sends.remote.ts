import * as v from 'valibot';
import { invalid } from '@sveltejs/kit';
import { form, getRequestEvent } from '$app/server';
import { adminRestaurant } from '#lib/server/access.js';
import { retryMessage, type RetryFailure } from '#lib/server/retries.js';

const RETRY_MESSAGES: Record<RetryFailure, string> = {
  'not-failed': 'That send is no longer failed. Someone may have retried it already.',
  'already-retrying': 'That send is being retried right now.',
  'already-delivered':
    'This offer already went out on a separate send, so this one is a duplicate.',
  superseded:
    'This guest has another failed attempt at the same message. Retry that one, and this record follows it.',
  cancelled: 'That campaign was stopped, so nobody else is being emailed from it.',
  paused: 'This restaurant is paused, so nothing is going out.',
  'opted-out': 'This guest has opted out of this channel since the send failed.',
  'not-configured': 'Sending is not configured on this deployment.',
  'bad-number': "That phone number isn't in a form we can text.",
  'offer-missing': 'This send carried an offer that no longer exists.',
  'offer-clicked': 'This guest already used their ordering link, so the message is moot.',
  'offer-redeemed': 'This guest already redeemed their gift in store, so the message is moot.',
  'offer-not-clicked':
    'This guest has not used their gift, online or in store, so there is no visit to ask about.',
  'no-review-url': 'This restaurant has no Google review link set.',
  'rate-limited': "That's as many retries as this restaurant gets today.",
  'send-failed': 'It failed again. The error on the row has been updated.'
};

/**
 * Re-sends one failed message. The restaurant id is re-authorized through
 * `adminRestaurant`; the message id is the form's, and `retryMessage` re-scopes
 * it to this restaurant inside its own WHERE, so an id from elsewhere matches nothing.
 */
export const retry = form(
  v.object({ id: v.pipe(v.string(), v.uuid()), messageId: v.string() }),
  async ({ id, messageId }) => {
    const rest = await adminRestaurant(id);
    const result = await retryMessage(rest.id, messageId, getRequestEvent().url.origin);
    if (!result.ok) invalid(RETRY_MESSAGES[result.reason]);
    return { retried: true as const };
  }
);
