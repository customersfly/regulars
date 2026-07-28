import { fail } from '@sveltejs/kit';
import { restaurantFromParams } from '$lib/server/admin-routes';
import { parsePage } from '$lib/server/paging';
import { listFailedSends, retryMessage, type RetryFailure } from '$lib/server/retries';
import type { Actions, PageServerLoad } from './$types';

// Wiring only. Authorization is the /admin guard in +layout.server.ts, which
// every route under the prefix inherits.

export const load: PageServerLoad = async (event) => {
  const rest = await restaurantFromParams(event);
  return { restaurant: rest, sends: await listFailedSends(rest.id, parsePage(event.url)) };
};

const RETRY_MESSAGES: Record<RetryFailure, string> = {
  'not-failed': 'That send is no longer failed — someone may have retried it already.',
  'already-retrying': 'That send is being retried right now.',
  'already-delivered': 'This offer already went out on a separate send, so this one is a duplicate.',
  superseded:
    'This guest has another failed attempt at the same message — retry that one, and this record follows it.',
  cancelled: 'That broadcast was stopped, so nobody else is being emailed from it.',
  paused: 'This restaurant is paused, so nothing is going out.',
  'opted-out': 'This guest has opted out of this channel since the send failed.',
  'not-configured': 'Sending is not configured on this deployment.',
  'bad-number': "That phone number isn't in a form we can text.",
  'offer-missing': 'This send carried an offer that no longer exists.',
  'offer-expired': 'That offer has expired — extend it first, then retry.',
  'offer-redeemed': 'That offer has already been redeemed.',
  'offer-not-redeemed': 'That offer has not been redeemed, so there is no visit to ask about.',
  'no-review-url': 'This restaurant has no Google review link set.',
  'rate-limited': "That's as many retries as this restaurant gets today.",
  'send-failed': 'It failed again — the error on the row has been updated.'
};

export const actions: Actions = {
  // The message id comes from the form, and retryMessage re-scopes it to this
  // restaurant inside its own WHERE, so an id from elsewhere matches nothing.
  retry: async (event) => {
    const rest = await restaurantFromParams(event);
    const id = (await event.request.formData()).get('messageId')?.toString() ?? '';
    const result = await retryMessage(rest.id, id, event.url.origin);
    if (!result.ok) return fail(400, { message: RETRY_MESSAGES[result.reason] });
    return { retried: true as const };
  }
};
