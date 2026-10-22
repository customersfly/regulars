import { error } from '@sveltejs/kit';
import { unsubscribe, subscriptionFor } from '#lib/server/email-subscription.js';
import type { Actions, PageServerLoad } from './$types';

// Email only: texts are stopped by replying STOP, which Twilio enforces. What
// the page reads and writes is `email-subscription.ts`. Opening it only reads.
export const load: PageServerLoad = async ({ url }) => {
  const found = await subscriptionFor(url.searchParams.get('token') ?? '');
  if (!found) error(404, 'This link doesn’t work');
  return found;
};

export const actions: Actions = {
  default: async ({ url }) => {
    // The token comes from the query string, never the body. Always reports
    // success, so an unknown token gives no enumeration signal.
    await unsubscribe(url.searchParams.get('token') ?? '');
    return { done: true as const };
  }
};
