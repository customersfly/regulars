import * as v from 'valibot';
import { invalid } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { form, getRequestEvent } from '$app/server';
import { adminRestaurant } from '#lib/server/access.js';
import { apiErrorCode, auth } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import { restaurant, restaurantMember, user } from '#lib/server/db/schema.js';
import { sendEmail } from '#lib/server/email/resend.js';
import { ownerInviteEmail } from '#lib/server/email/templates/owner-invite.js';
import { ensureAutomations } from '#lib/server/automations.js';
import { restaurantSettings } from '#lib/server/restaurant-form.js';
import { EMAIL_RE } from '#lib/server/validation.js';
import { redeemsOnline } from '#lib/redemption.js';
import { logError } from '#lib/server/log.js';

/**
 * The restaurant page's writes. Each form carries the restaurant's id as a
 * hidden field and re-authorizes it through `adminRestaurant`; the hook leaves
 * remote calls to the function.
 */

const id = v.pipe(v.string(), v.uuid());
const text = v.pipe(v.string(), v.trim());

/**
 * The provisioning facts, and nothing an owner edits: `restaurantSettings`
 * names exactly the columns written, so a post carrying owner fields reaches none.
 */
export const save = form(
  v.object({ id, ...restaurantSettings.entries }),
  async ({ id, ...columns }) => {
    const row = await adminRestaurant(id);

    // A switch to a mode with an online door needs an ordering site already
    // stored, or every sent link 404s. Only a switch is refused, never a save
    // that leaves the mode alone.
    if (
      columns.redemption !== row.redemption &&
      redeemsOnline(columns.redemption) &&
      !row.orderingUrl
    ) {
      invalid(
        "This restaurant has no ordering site yet. Add it from the owner's Settings first, then change the mode."
      );
    }

    try {
      await db.update(restaurant).set(columns).where(eq(restaurant.id, row.id));
    } catch (e) {
      logError('admin: saving restaurant failed', e);
      invalid("Couldn't save those changes.");
    }

    // A welcome left with nothing to issue, and a birthday or referral
    // programme this restaurant never got: this save is the way back. The save
    // itself has landed, so a failed repair is logged, not reported.
    try {
      await ensureAutomations(row.id);
    } catch (e) {
      logError('admin: repairing automations failed', e);
    }

    return { saved: true as const };
  }
);

export const togglePause = form(v.object({ id }), async ({ id }) => {
  const row = await adminRestaurant(id);

  const pausedAt = row.pausedAt ? null : new Date();
  await db.update(restaurant).set({ pausedAt }).where(eq(restaurant.id, row.id));
  return { paused: pausedAt !== null };
});

/** Give this restaurant to an owner, creating their account if they have none. */
export const inviteOwner = form(
  v.object({
    id,
    email: v.pipe(text, v.toLowerCase(), v.regex(EMAIL_RE, 'Please enter a valid email address.')),
    name: v.pipe(text, v.nonEmpty("Please enter the owner's name."))
  }),
  async ({ id, email, name }, issue) => {
    const row = await adminRestaurant(id);
    const event = getRequestEvent();

    // An address that already owns somewhere gains a restaurant rather than being refused.
    const [existing] = await db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.email, email))
      .limit(1);

    if (existing && existing.role !== 'owner') {
      invalid(
        issue.email(
          existing.role === 'admin'
            ? 'That email is a CustomersFly admin account, which already reaches every restaurant.'
            : 'That email already has a CustomersFly account that is not an owner.'
        )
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
          headers: event.request.headers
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
        .values({ userId, restaurantId: row.id })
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
        restaurantName: row.name,
        loginUrl: `${event.url.origin}/login`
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
 * row and nothing else. The account and its sessions stay; every request
 * re-checks membership.
 */
export const removeOwner = form(v.object({ id, userId: v.string() }), async ({ id, userId }) => {
  const row = await adminRestaurant(id);

  const [member] = await db
    .select({ role: user.role, email: user.email })
    .from(restaurantMember)
    .innerJoin(user, eq(user.id, restaurantMember.userId))
    .where(and(eq(restaurantMember.userId, userId), eq(restaurantMember.restaurantId, row.id)))
    .limit(1);

  // Already gone is the outcome asked for, not a failure.
  if (!member) return { removed: true as const, email: null };
  if (member.role !== 'owner') invalid('Only owners can be removed here.');

  await db
    .delete(restaurantMember)
    .where(and(eq(restaurantMember.userId, userId), eq(restaurantMember.restaurantId, row.id)));
  return { removed: true as const, email: member.email };
});
