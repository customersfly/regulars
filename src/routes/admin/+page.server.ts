import { fail } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { apiErrorCode, auth } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { restaurant, restaurantMember, user } from '$lib/server/db/schema';
import { sendEmail } from '$lib/server/email/resend';
import { ownerInviteEmail } from '$lib/server/email/templates/owner-invite';
import { JOBS, type JobName, checkJobHealth, jobHealth } from '$lib/server/job-health';
import { countAgedOut } from '$lib/server/sequence';
import { EMPTY_ACTIVITY, restaurantActivity, setupGaps } from '$lib/server/setup-state';
import { issueStaffCredential, staffEmailFor } from '$lib/server/staff';
import { formatAge } from '$lib/server/time';
import { EMAIL_RE } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

/** Logs a failed age-out count and reports it as unknown, never as zero. */
const agedOutUnknown = (kind: string) => (e: unknown) => {
  console.error(`admin: could not count ${kind} age-out: ${e instanceof Error ? e.message : e}`);
  return null;
};

export const load: PageServerLoad = async ({ url }) => {
  // `checkJobHealth` here is the last alert trigger, and the only one that
  // fires when *every* schedule has stopped — the ring of cross-checks in the
  // cron endpoints needs at least one of them still running. Non-throwing, so a
  // broken check can never 500 this page.
  //
  // It rides along in this Promise.all rather than gating it: the check writes
  // only `alerted_at`, and `jobHealth()` reads only `last_success_at`, so
  // there is nothing for the two to disagree about and no reason to pay a
  // second round trip for the ordering.
  //
  // New queries go before those two, never after: the trailing entries are the
  // ones nobody destructures, and that has to stay visible at a glance.
  const [restaurants, members, activity, agedOutReminders, agedOutReviews, jobs] = await Promise.all([
    db
      .select({
        id: restaurant.id,
        name: restaurant.name,
        slug: restaurant.slug,
        logoKey: restaurant.logoKey,
        pausedAt: restaurant.pausedAt,
        isDemo: restaurant.isDemo,
        // Read for the setup state rather than for display — a restaurant
        // missing any of the three still works, just quietly less well.
        address: restaurant.address,
        googleReviewUrl: restaurant.googleReviewUrl,
        contactEmail: restaurant.contactEmail
      })
      .from(restaurant)
      .orderBy(asc(restaurant.name)),
    // One query for every restaurant's people, folded in memory below — the
    // same shape as before, now reached through the membership table. An
    // account with several restaurants appears once per restaurant, which is
    // exactly what a per-restaurant list wants.
    db
      .select({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        restaurantId: restaurantMember.restaurantId
      })
      .from(restaurantMember)
      .innerJoin(user, eq(user.id, restaurantMember.userId))
      .orderBy(asc(user.email)),
    restaurantActivity(),
    // Guests who reached the end of the sequence's window unsent. Recomputed
    // here rather than read from anywhere: the run that noticed only ever wrote
    // it to a log line, and re-deriving with the same function the sender uses
    // is what keeps this page and the job from disagreeing about the rule.
    // A day's band rather than the run's three hours — this is a page somebody
    // opens occasionally, not a tick.
    //
    // Caught rather than allowed to reject, and this is the one query here that
    // needs it: it is much the heaviest — four joins and two anti-joins over
    // `offer`, which grows with every guest — while everything else on this page
    // reads a handful of rows. A `Promise.all` rejects as a whole, so a
    // statement timeout on this one alone would 500 the page that is the *last*
    // trigger of the dead-man's switch, precisely when somebody is opening it to
    // find out why nothing is sending. `runSequence` guards the same call for
    // the same reason. `null` is not zero: the card says nothing rather than
    // claiming nothing was lost.
    countAgedOut('reminder', new Date(), 24 * 3_600_000).catch(agedOutUnknown('reminder')),
    countAgedOut('review-request', new Date(), 24 * 3_600_000).catch(
      agedOutUnknown('review-request')
    ),
    jobHealth(),
    // Every job, driven by JOBS rather than named here: this is the trigger
    // that fires when the schedules are all down together, so it is the one
    // place that must not fall behind a job somebody added to the ring.
    ...(Object.keys(JOBS) as JobName[]).map((job) => checkJobHealth(job, url.origin))
  ]);

  return {
    jobs,
    agedOut: { reminders: agedOutReminders, reviewRequests: agedOutReviews },
    restaurants: restaurants.map((r) => {
      const owners = members.filter((m) => m.restaurantId === r.id && m.role === 'owner');
      const hasStaffCredential = members.some(
        (m) => m.restaurantId === r.id && m.role === 'staff'
      );
      const seen = activity.get(r.id) ?? EMPTY_ACTIVITY;
      return {
        ...r,
        owners,
        hasStaffCredential,
        staffEmail: staffEmailFor(r.slug),
        // Derived here rather than in the template so the list and the detail
        // page cannot reach different verdicts from the same row.
        setup: setupGaps({ ...r, hasOwner: owners.length > 0, hasStaffCredential }),
        // Each field named rather than spread: the age is the one that needs
        // formatting, and a rest-spread would carry a future fourth field
        // through raw without anyone noticing it had been missed.
        //
        // Formatted here because `formatAge` is server-only, and shipping the
        // instant would have the browser re-derive it against a different
        // clock — the same reason `jobHealth` hands over a finished string.
        activity: {
          vips: seen.vips,
          redemptions: seen.redemptions,
          lastSignup:
            seen.lastSignupAgeSeconds === null ? null : formatAge(seen.lastSignupAgeSeconds)
        }
      };
    })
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

    // An address that already owns somewhere gains a restaurant rather than
    // being refused — the whole point of membership. Only an owner qualifies:
    // an admin already reaches every restaurant, and a staff login's identity
    // is one restaurant's slug, so neither can meaningfully be handed another.
    const [existing] = await db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.email, email))
      .limit(1);

    if (existing && existing.role !== 'owner') {
      // Named rather than assumed: `role` is nullable, and admins are inserted
      // by hand, so "not an owner" is not the same as "staff". Saying staff for
      // a row with no role at all would send someone looking for an account
      // that does not exist.
      const REFUSALS: Record<string, string> = {
        admin: 'That email is a CustomersFly admin account, which already reaches every restaurant.',
        staff: 'That email is a staff login, which belongs to one restaurant and cannot own another.'
      };
      return fail(400, {
        message:
          REFUSALS[existing.role ?? ''] ??
          'That email already has a CustomersFly account that is not an owner.'
      });
    }

    let userId = existing?.id;
    if (!userId) {
      try {
        // Passing the admin's own headers is what authorizes this call. Without
        // them Better Auth treats it as a trusted machine call and skips the
        // permission check entirely — never omit them in a request handler.
        const created = await auth.api.createUser({
          // No password: owners sign in with an emailed code, and an account
          // with no credential record simply cannot be password-guessed.
          body: { email, name, role: 'owner' },
          headers: event.request.headers
        });
        userId = created.user.id;
      } catch (e) {
        // The lookup above handles the ordinary duplicate. This one is the
        // race: two admins inviting the same new address at once, or one
        // double-submitting. Both miss the lookup, both create, and the loser
        // lands here — where the account now genuinely exists, so saying so
        // and asking for a retry is both true and actionable, unlike the
        // generic failure below.
        if (apiErrorCode(e) === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') {
          return fail(409, {
            message: 'That account was just created by someone else. Invite again to add this restaurant.'
          });
        }
        console.error(
          `admin: creating owner failed: ${apiErrorCode(e) ?? (e instanceof Error ? e.message : e)}`
        );
        return fail(500, { message: "Couldn't create that owner account. Please try again." });
      }
    }

    try {
      // Idempotent on purpose: inviting the same owner twice is not an error,
      // it is the admin confirming something already true. The unique index is
      // what makes that safe to say.
      await db
        .insert(restaurantMember)
        .values({ userId, restaurantId })
        .onConflictDoNothing({
          target: [restaurantMember.userId, restaurantMember.restaurantId]
        });
    } catch (e) {
      console.error(`admin: linking owner failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { message: "Couldn't link that owner to the restaurant." });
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
