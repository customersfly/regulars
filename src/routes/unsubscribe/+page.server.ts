import { subscriptionFor, unsubscribe } from '$lib/server/email-subscription';
import type { Actions, PageServerLoad } from './$types';

// The email opt-out only: texts are stopped by replying STOP, which Twilio
// enforces, so there is deliberately no SMS button here. What the page reads
// and writes is `email-subscription.ts`.
export const load: PageServerLoad = async ({ url }) => {
  const found = await subscriptionFor(url.searchParams.get('token') ?? '');
  if (!found) return { status: 'not-found' as const };
  return {
    status: found.emailOptedOutAt ? ('already' as const) : ('confirm' as const),
    restaurantName: found.restaurantName,
    logoKey: found.logoKey,
    accent: found.accent
  };
};

export const actions: Actions = {
  default: async ({ url }) => {
    // Token comes from the query string, never from the body.
    await unsubscribe(url.searchParams.get('token') ?? '');
    // Always reports success, so an unknown token gives no enumeration signal.
    return { done: true as const };
  }
};
