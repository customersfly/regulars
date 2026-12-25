import { getRequestEvent, query } from '$app/server';
import * as v from 'valibot';
import { signupUrl } from '#lib/guest-links.js';
import { dashboardStats, recentActivity } from '#lib/server/dashboard.js';
import { requireRestaurant } from '#lib/server/guards.js';
import { qrSvg } from '#lib/server/qr.js';

/** Everything Results draws, its queries started together. */
export const getResults = query(v.pipe(v.string(), v.minLength(1)), async (slug) => {
  const r = await requireRestaurant(slug);
  const [stats, activity] = await Promise.all([
    dashboardStats(r),
    // The demo's activity is the demo's own to lay over; every row here is a real guest.
    r.isDemo ? [] : recentActivity(r.id),
  ]);
  const url = signupUrl(new URL(getRequestEvent().request.url).origin, r.slug);
  return {
    stats,
    activity,
    signupUrl: url,
    qrSvg: qrSvg(url),
    // Whether a printable table card exists; its key stays on the server.
    card: { ready: r.qrPdfKey !== null, uploadedAt: r.qrPdfUploadedAt },
  };
});
