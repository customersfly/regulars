import { dashboardStats, recentActivity } from '#lib/server/dashboard.js';
import { restaurantOf } from '#lib/server/access.js';
import { signupUrl } from '#lib/guest-links.js';
import { qrSvg } from '#lib/server/qr.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event);

  // The demo restaurant's figures are the ones `/demo/dashboard` draws; its
  // activity list is empty, since every row there is a real row.
  const [stats, activity] = await Promise.all([
    dashboardStats(rest),
    rest.isDemo ? [] : recentActivity(rest.id)
  ]);

  const url = signupUrl(event.url.origin, rest.slug);

  return {
    stats,
    activity,
    signupUrl: url,
    qrSvg: qrSvg(url),
    // Whether a printable table card exists, and when; the key stays on the server.
    card: { ready: rest.qrPdfKey !== null, madeAt: rest.qrPdfUploadedAt }
  };
};
