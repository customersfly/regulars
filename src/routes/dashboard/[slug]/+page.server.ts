import { ownerStats } from '$lib/server/dashboard-stats';
import { requireMembership } from '$lib/server/membership';
import { qrSvg } from '$lib/server/qr';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.slug);

  const stats = await ownerStats(rest);

  // The request's origin, like every other link the app builds, so the code on
  // screen is the one for the site you are looking at — localhost, LAN, preview
  // or production — and not whichever one an env var was last set to.
  const signupUrl = `${event.url.origin}/${rest.slug}/vip`;

  return {
    restaurantName: rest.name,
    slug: rest.slug,
    paused: rest.pausedAt !== null,
    timezone: rest.timezone,
    stats,
    signupUrl,
    qrSvg: qrSvg(signupUrl)
  };
};
