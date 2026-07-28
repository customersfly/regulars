import { fail } from '@sveltejs/kit';
import { asc, eq, isNotNull } from 'drizzle-orm';
import { apiErrorCode, auth } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { restaurant, user } from '$lib/server/db/schema';
import { sendEmail } from '$lib/server/email/resend';
import { ownerInviteEmail } from '$lib/server/email/templates/owner-invite';
import { checkJobHealth, jobHealth } from '$lib/server/job-health';
import { issueStaffCredential, staffEmailFor } from '$lib/server/staff';
import { EMAIL_RE } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
  // The third trigger, and the only one that fires when *both* schedules have
  // stopped — the cross-checks in the two cron endpoints need one of them
  // still running. Non-throwing, so a broken check can never 500 this page.
  //
  // Run first, not folded into the Promise.all below: `jobHealth()` has to
  // read the table *after* a check has had the chance to claim it, or a page
  // load that itself discovers an outage would show the job as "ok" for one
  // refresh — correct at the moment it was read, but not what the admin who
  // just got the alert email is looking at.
  await Promise.all([
    checkJobHealth('sequence', url.origin),
    checkJobHealth('broadcast-drain', url.origin)
  ]);

  const [restaurants, members, jobs] = await Promise.all([
    db
      .select({
        id: restaurant.id,
        name: restaurant.name,
        slug: restaurant.slug,
        logoKey: restaurant.logoKey,
        pausedAt: restaurant.pausedAt,
        isDemo: restaurant.isDemo
      })
      .from(restaurant)
      .orderBy(asc(restaurant.name)),
    db
      .select({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        restaurantId: user.restaurantId
      })
      .from(user)
      .where(isNotNull(user.restaurantId))
      .orderBy(asc(user.email)),
    jobHealth()
  ]);

  return {
    jobs,
    restaurants: restaurants.map((r) => ({
      ...r,
      owners: members.filter((m) => m.restaurantId === r.id && m.role === 'owner'),
      hasStaffCredential: members.some((m) => m.restaurantId === r.id && m.role === 'staff'),
      staffEmail: staffEmailFor(r.slug)
    }))
  };
};

async function findRestaurant(id: string) {
  const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id)).limit(1);
  return row;
}

export const actions: Actions = {
  inviteOwner: async (event) => {
    const formData = await event.request.formData();
    const restaurantId = formData.get('restaurantId')?.toString() ?? '';
    const email = (formData.get('email')?.toString() ?? '').trim().toLowerCase();
    const name = (formData.get('name')?.toString() ?? '').trim();

    if (!EMAIL_RE.test(email)) return fail(400, { message: 'Please enter a valid email address.' });
    if (!name) return fail(400, { message: "Please enter the owner's name." });

    const row = await findRestaurant(restaurantId);
    if (!row) return fail(404, { message: 'That restaurant no longer exists.' });

    try {
      // Passing the admin's own headers is what authorizes this call. Without
      // them Better Auth treats it as a trusted machine call and skips the
      // permission check entirely — never omit them in a request handler.
      await auth.api.createUser({
        body: {
          email,
          name,
          role: 'owner',
          // No password: owners sign in with an emailed code, and an account
          // with no credential record simply cannot be password-guessed.
          data: { restaurantId }
        },
        headers: event.request.headers
      });
    } catch (e) {
      // Only the duplicate-email code means what the friendly message says.
      // createUser throws the same APIError class for permission failures and
      // for a role missing from the ROLES map, and reporting those as
      // "already has an account" would hide a real misconfiguration.
      if (apiErrorCode(e) === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') {
        return fail(400, {
          message:
            'That email already has a CustomersFly account. One account belongs to one restaurant.'
        });
      }
      console.error(
        `admin: creating owner failed: ${apiErrorCode(e) ?? (e instanceof Error ? e.message : e)}`
      );
      return fail(500, { message: "Couldn't create that owner account. Please try again." });
    }

    const sent = await sendEmail(
      email,
      ownerInviteEmail({
        firstName: name.split(' ')[0],
        restaurantName: row.name,
        loginUrl: `${event.url.origin}/login`
      })
    );

    // Deliberately not written to the message ledger: that table is the guest
    // delivery history the restaurant sees. This is a one-off provisioning
    // action whose outcome the admin reads below as it happens, and Resend's
    // own log is the place to go looking afterwards.
    return {
      invited: true as const,
      email,
      // The account exists either way — say so plainly rather than implying the
      // invite is pending when only the email failed.
      emailSent: sent.ok
    };
  },

  staffCredential: async (event) => {
    const formData = await event.request.formData();
    const restaurantId = formData.get('restaurantId')?.toString() ?? '';

    const row = await findRestaurant(restaurantId);
    if (!row) return fail(404, { message: 'That restaurant no longer exists.' });

    // Authorization for this is the /admin guard, which the hook and this
    // route's layout both enforce. The owner dashboard calls the same helper
    // after establishing it a different way — see issueStaffCredential.
    try {
      // Shown once and never stored in readable form — Better Auth keeps only
      // the hash, so a lost password is re-rotated rather than looked up.
      return { credential: true as const, ...(await issueStaffCredential(row)) };
    } catch (e) {
      console.error(`admin: staff credential failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { message: "Couldn't set the staff password. Please try again." });
    }
  }
};
