import { fail } from '@sveltejs/kit';
import { asc, eq, isNotNull } from 'drizzle-orm';
import { apiErrorCode, auth } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { restaurant, user } from '$lib/server/db/schema';
import { generateStaffPassword } from '$lib/server/codes';
import { sendEmail } from '$lib/server/email/resend';
import { ownerInviteEmail } from '$lib/server/email/templates/owner-invite';
import { recordMessage } from '$lib/server/offers';
import { staffEmailFor } from '$lib/server/staff';
import { EMAIL_RE } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
  const [restaurants, members] = await Promise.all([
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
      .orderBy(asc(user.email))
  ]);

  return {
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

    // Until now a failed invite left no trace at all: the account existed and
    // the email was simply gone. The ledger is what makes it findable later.
    await recordMessage({
      channel: 'email',
      kind: 'invite',
      recipient: email,
      status: sent.ok ? 'sent' : 'failed',
      restaurantId: row.id,
      providerId: sent.ok ? (sent.id ?? null) : null,
      error: sent.ok ? null : (sent.error ?? null)
    });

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

    const email = staffEmailFor(row.slug);
    const password = generateStaffPassword();

    const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1);

    try {
      if (existing) {
        await auth.api.setUserPassword({
          body: { userId: existing.id, newPassword: password },
          headers: event.request.headers
        });
        // setUserPassword leaves existing sessions alive, so a rotation
        // prompted by staff turnover would otherwise change nothing for the
        // person we're rotating it away from.
        await auth.api.revokeUserSessions({
          body: { userId: existing.id },
          headers: event.request.headers
        });
      } else {
        await auth.api.createUser({
          body: {
            email,
            name: `${row.name} staff`,
            password,
            role: 'staff',
            data: { restaurantId }
          },
          headers: event.request.headers
        });
      }
    } catch (e) {
      console.error(`admin: staff credential failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { message: "Couldn't set the staff password. Please try again." });
    }

    // Shown once and never stored in readable form — Better Auth keeps only the
    // hash, so a lost password is re-rotated rather than looked up.
    return { credential: true as const, rotated: !!existing, email, password };
  }
};
