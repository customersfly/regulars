import { ownerActivity } from '$lib/server/dashboard-activity';
import { ownerStats } from '$lib/server/dashboard-stats';
import { demoDashboardStats } from '$lib/server/demo-stats';
import { requireMembership } from '$lib/server/membership';
import { qrSvg } from '$lib/server/qr';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.slug);

  // The demo restaurant's figures are generated, not counted, so its owner
  // view draws the same numbers `/demo/dashboard` does. Its activity list is
  // empty rather than invented: every row in that card is a real row.
  const [stats, activity] = await Promise.all([
    rest.isDemo ? demoDashboardStats(rest) : ownerStats(rest),
    rest.isDemo ? [] : ownerActivity(rest)
  ]);

  // The request's origin, never an env var, so the code is for the site you are looking at.
  const signupUrl = `${event.url.origin}/${rest.slug}/vip`;

  return {
    restaurantName: rest.name,
    slug: rest.slug,
    paused: rest.pausedAt !== null,
    timezone: rest.timezone,
    stats,
    activity,
    signupUrl,
    qrSvg: qrSvg(signupUrl),
    // Whether a printable table card exists, and when; the key stays on the server.
    card: { ready: rest.qrPdfKey !== null, madeAt: rest.qrPdfUploadedAt }
  };
};
