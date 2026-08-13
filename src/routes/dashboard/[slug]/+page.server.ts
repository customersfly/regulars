import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { user } from '$lib/server/db/schema';
import { ownerStats } from '$lib/server/dashboard-stats';
import { requireMembership } from '$lib/server/membership';
import { qrSvg } from '$lib/server/qr';
import { issueStaffCredential, staffEmailFor } from '$lib/server/staff';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.slug);

  const [stats, [staffUser]] = await Promise.all([
    ownerStats(rest),
    db.select({ id: user.id }).from(user).where(eq(user.email, staffEmailFor(rest.slug))).limit(1)
  ]);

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
    qrSvg: qrSvg(signupUrl),
    staff: { email: staffEmailFor(rest.slug), exists: Boolean(staffUser) }
  };
};

export const actions: Actions = {
  /**
   * Rotate the shared staff password (functional spec §3). The admin action of
   * the same name calls the identical helper; the only difference is how each
   * route establishes the right to do it — `/admin` by the admin guard, here by
   * re-checking the membership named in the URL. The parent layout's check does
   * not cover this: a POST to a form action runs no parent load.
   */
  rotateStaff: async (event) => {
    const rest = await requireMembership(event, event.params.slug);
    try {
      const credential = await issueStaffCredential(rest);
      return { credential: true, ...credential };
    } catch (e) {
      console.error('dashboard: staff credential failed:', e);
      return fail(500, { message: "We couldn't set a new staff password just now." });
    }
  }
};
