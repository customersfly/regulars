import { ownerActivity } from '$lib/server/dashboard-activity';
import { dashboardStats } from '$lib/server/dashboard-stats';
import { requireMembership } from '$lib/server/membership';
import { signupUrl } from '$lib/guest-links';
import { qrSvg } from '$lib/server/qr';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.slug);

  // The demo restaurant's view draws the same numbers `/demo/dashboard` does.
  // Its activity list is empty rather than invented: every row in that card is
  // a real row.
  const [stats, activity] = await Promise.all([
    dashboardStats(rest),
    rest.isDemo ? [] : ownerActivity(rest)
  ]);

  const url = signupUrl(event.url.origin, rest.slug);

  return {
    slug: rest.slug,
    paused: rest.pausedAt !== null,
    stats,
    activity,
    signupUrl: url,
    qrSvg: qrSvg(url),
    // Whether a printable table card exists, and when; the key stays on the server.
    card: { ready: rest.qrPdfKey !== null, madeAt: rest.qrPdfUploadedAt }
  };
};
