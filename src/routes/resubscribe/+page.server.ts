import { resubscribe, subscriptionFor } from '$lib/server/email-subscription';
import type { Actions, PageServerLoad } from './$types';

// The mirror of /unsubscribe, and the only way back onto the email list. What
// the page reads and writes is `email-subscription.ts`.
export const load: PageServerLoad = async ({ url }) => {
  const found = await subscriptionFor(url.searchParams.get('token') ?? '');
  if (!found) return { status: 'not-found' as const };
  return {
    status: found.emailOptedOutAt ? ('confirm' as const) : ('already' as const),
    restaurantName: found.restaurantName,
    restaurantSlug: found.restaurantSlug,
    logoKey: found.logoKey,
    accent: found.accent
  };
};

export const actions: Actions = {
  default: async ({ url }) => {
    // Token comes from the query string, never from the body.
    await resubscribe(url.searchParams.get('token') ?? '');
    // Always reports success, so an unknown token gives no enumeration signal.
    return { done: true as const };
  }
};
