import { invalid } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { and, eq } from 'drizzle-orm';
import { adminForm } from '#lib/server/access.js';
import { apiErrorCode, auth } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import { restaurant, restaurantMember, user } from '#lib/server/db/schema.js';
import { sendEmail } from '#lib/server/email/resend.js';
import { ownerInviteEmail } from '#lib/server/email/templates/owner-invite.js';
import { EMAIL_RE, text, wanted } from '#lib/server/validation.js';
import { logError } from '#lib/server/log.js';

// The wanted state, not a flip: a stale tab must not resume a paused restaurant.
// Pausing one already paused keeps the instant it stopped.
export const togglePause = adminForm(v.object({ paused: wanted }), async (rest, { paused }) => {
  const pausedAt = paused ? (rest.pausedAt ?? new Date()) : null;
  await db.update(restaurant).set({ pausedAt }).where(eq(restaurant.id, rest.id));
  return { paused };
});

/** Give this restaurant to an owner, creating their account if they have none. */
export const inviteOwner = adminForm(
  v.object({ name: text, email: text }),
  async (rest, data, issue) => {
    const email = data.email.toLowerCase();
    const { name } = data;

    const issues = [];
    if (!name) issues.push(issue.name("Please enter the owner's name."));
    if (!EMAIL_RE.test(email)) issues.push(issue.email('Please enter a valid email address.'));
    if (issues.length > 0) invalid(...issues);

    // An address that already owns somewhere gains a restaurant rather than being refused.
    const [existing] = await db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.email, email))
      .limit(1);

    if (existing && existing.role !== 'owner') {
      invalid(
        existing.role === 'admin'
          ? 'That email is a CustomersFly admin account, which already reaches every restaurant.'
          : 'That email already has a CustomersFly account that is not an owner.'
      );
    }

    let userId = existing?.id;
    if (!userId) {
      try {
        // The admin's own headers are what authorizes this call: without them
        // Better Auth treats it as a trusted machine call and skips the check.
        const created = await auth.api.createUser({
          // No password: owners sign in with an emailed code.
          body: { email, name, role: 'owner' },
          headers: getRequestEvent().request.headers
        });
        userId = created.user.id;
      } catch (e) {
        // The race the lookup above misses: two invites for the same new
        // address at once. The account now exists, so say so and ask for a retry.
        if (apiErrorCode(e) === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') {
          invalid(
            'That account was just created by someone else. Invite again to add this restaurant.'
          );
        }
        logError('admin: creating owner failed', apiErrorCode(e) ?? e);
        invalid("Couldn't create that owner account. Please try again.");
      }
    }

    try {
      // Idempotent: inviting the same owner twice is not an error.
      await db
        .insert(restaurantMember)
        .values({ userId, restaurantId: rest.id })
        .onConflictDoNothing({
          target: [restaurantMember.userId, restaurantMember.restaurantId]
        });
    } catch (e) {
      logError('admin: linking owner failed', e);
      invalid("Couldn't link that owner to the restaurant.");
    }

    const sent = await sendEmail(
      email,
      ownerInviteEmail({
        name,
        restaurantName: rest.name,
        loginUrl: `${getRequestEvent().url.origin}/login`
      })
    );

    // Not written to the message ledger: that table is the guest delivery history.
    return {
      invited: true as const,
      email,
      // The account exists either way, even when only the email failed.
      emailSent: sent.ok
    };
  }
);

/**
 * Take a restaurant away from an owner: deletes the one `restaurant_member`
 * row and nothing else. The account and its sessions stay; the hook re-checks
 * membership on every request.
 */
export const removeOwner = adminForm(v.object({ userId: text }), async (rest, { userId }) => {
  const [member] = await db
    .select({ role: user.role, email: user.email })
    .from(restaurantMember)
    .innerJoin(user, eq(user.id, restaurantMember.userId))
    .where(and(eq(restaurantMember.userId, userId), eq(restaurantMember.restaurantId, rest.id)))
    .limit(1);

  // Already gone is the outcome asked for, not a failure.
  if (!member) return { removed: true as const };
  if (member.role !== 'owner') invalid('Only owners can be removed here.');

  await db
    .delete(restaurantMember)
    .where(and(eq(restaurantMember.userId, userId), eq(restaurantMember.restaurantId, rest.id)));
  return { removed: true as const, email: member.email };
});
