import { error, fail } from '@sveltejs/kit';
import { and, asc, count, eq } from 'drizzle-orm';
import { apiErrorCode, auth } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { customer, restaurant, restaurantMember, user } from '$lib/server/db/schema';
import { sendEmail } from '$lib/server/email/resend';
import { ownerInviteEmail } from '$lib/server/email/templates/owner-invite';
import { offerTotals } from '$lib/server/offer-list';
import {
  ensureBirthdayCampaign,
  ensureReferralCampaign,
  findBirthdayCampaign,
  findCampaignRow,
  findWelcomeCampaign,
  healEmptyAutomation
} from '$lib/server/offers';
import { REFERRAL_DEFAULTS } from '$lib/server/referrals';
import { isPlacesConfigured } from '$lib/server/places';
import { parseRestaurantSettings } from '$lib/server/restaurant-form';
import { redeemsOnline } from '$lib/redemption';
import { SETUP_CHECKS, setupGaps } from '$lib/server/setup-state';
import { EMAIL_RE } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

async function findRestaurant(id: string) {
  const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id)).limit(1);
  return row;
}

export const load: PageServerLoad = async (event) => {
  const row = await findRestaurant(event.params.id);
  if (!row) error(404, 'Restaurant not found');

  const [members, guests, offers] = await Promise.all([
    db
      .select({ id: user.id, email: user.email, name: user.name, role: user.role })
      .from(restaurantMember)
      .innerJoin(user, eq(user.id, restaurantMember.userId))
      .where(eq(restaurantMember.restaurantId, row.id))
      .orderBy(asc(user.email)),
    // Counted here rather than through `restaurantActivity`, which scans every restaurant's rows.
    db.select({ total: count() }).from(customer).where(eq(customer.restaurantId, row.id)),
    offerTotals(row.id)
  ]);

  const owners = members.filter((m) => m.role === 'owner');

  return {
    restaurant: row,
    owners,
    // The same call the list makes, so the two pages agree on "ready".
    setup: setupGaps({ ...row, hasOwner: owners.length > 0 }),
    // A component cannot import `$lib/server`, so the full list travels with the data.
    setupChecks: SETUP_CHECKS,
    // `failedSends` is the layout's: its count rides the rail on every page.
    activity: { guests: Number(guests[0]?.total ?? 0), ...offers },
    placesEnabled: isPlacesConfigured(),
    timezones: Intl.supportedValuesOf('timeZone')
  };
};

export const actions: Actions = {
  /**
   * The provisioning facts, and nothing an owner edits: `parseRestaurantSettings`
   * returns exactly the columns written, so a post carrying owner fields reaches none.
   */
  save: async (event) => {
    const row = await findRestaurant(event.params.id);
    if (!row) error(404, 'Restaurant not found');

    const form = parseRestaurantSettings(await event.request.formData());
    if (form.message) return fail(400, { values: form.values, message: form.message });

    // A switch to a mode with an online door needs an ordering site already
    // stored, or every sent link 404s. Only a switch is refused, never a save
    // that leaves the mode alone.
    if (
      form.parsed.redemption !== row.redemption &&
      redeemsOnline(form.parsed.redemption) &&
      !row.orderingUrl
    ) {
      return fail(400, {
        values: form.values,
        message:
          "This restaurant has no ordering site yet. Add it from the owner's Settings first, then change the mode."
      });
    }

    try {
      await db.update(restaurant).set(form.parsed).where(eq(restaurant.id, row.id));
    } catch (e) {
      console.error(`admin: saving restaurant failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { values: form.values, message: "Couldn't save those changes." });
    }

    try {
      // A welcome with no active offer is a signup page that 500s; this save is the way back.
      if (await healEmptyAutomation(row.id, 'welcome')) {
        console.warn(`admin: restored a welcome offer for ${row.slug}, which had none active`);
      }
    } catch (e) {
      console.error(`admin: welcome offer heal failed: ${e instanceof Error ? e.message : e}`);
    }

    try {
      // The birthday campaign, for restaurants provisioned before it existed.
      // Guarded by a lookup: `ensureCampaign` writes the description it is
      // given and would overwrite the owner's wording on every save. Created
      // as a draft, since switching it on is the owner's own click.
      const welcome = await findWelcomeCampaign(row.id);
      if (welcome && !(await findBirthdayCampaign(row.id))) {
        await ensureBirthdayCampaign(row.id, {
          description: welcome.description,
          statusOnCreate: 'draft'
        });
      }
    } catch (e) {
      console.error(
        `admin: birthday campaign self-heal failed: ${e instanceof Error ? e.message : e}`
      );
    }

    try {
      // The same heal for the referral programme, for a restaurant whose
      // creation lost it. Active, not a draft: on is the programme's default,
      // and the migration gave every older restaurant the same. Guarded on the
      // row, not `findCampaign`: a programme with its reward retired is the
      // owner's doing and is left alone.
      if (!(await findCampaignRow(row.id, 'referral'))) {
        await ensureReferralCampaign(row.id, { description: REFERRAL_DEFAULTS.description });
      }
    } catch (e) {
      console.error(
        `admin: referral campaign self-heal failed: ${e instanceof Error ? e.message : e}`
      );
    }

    return { saved: true as const };
  },

  togglePause: async (event) => {
    const row = await findRestaurant(event.params.id);
    if (!row) error(404, 'Restaurant not found');

    const pausedAt = row.pausedAt ? null : new Date();
    await db.update(restaurant).set({ pausedAt }).where(eq(restaurant.id, row.id));
    return { paused: pausedAt !== null };
  },

  /**
   * Give this restaurant to an owner, creating their account if they have none.
   * Failures answer with `inviteMessage`, never `message`: the page renders
   * `message` inside the settings form, where it would read as a failed save.
   */
  inviteOwner: async (event) => {
    const row = await findRestaurant(event.params.id);
    if (!row) error(404, 'Restaurant not found');

    const formData = await event.request.formData();
    const email = (formData.get('email')?.toString() ?? '').trim().toLowerCase();
    const name = (formData.get('name')?.toString() ?? '').trim();

    if (!EMAIL_RE.test(email)) {
      return fail(400, { inviteMessage: 'Please enter a valid email address.' });
    }
    if (!name) return fail(400, { inviteMessage: "Please enter the owner's name." });

    // An address that already owns somewhere gains a restaurant rather than being refused.
    const [existing] = await db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.email, email))
      .limit(1);

    if (existing && existing.role !== 'owner') {
      // `role` is nullable, so "not an owner" carries no further information on its own.
      const REFUSALS: Record<string, string> = {
        admin: 'That email is a CustomersFly admin account, which already reaches every restaurant.'
      };
      return fail(400, {
        inviteMessage:
          REFUSALS[existing.role ?? ''] ??
          'That email already has a CustomersFly account that is not an owner.'
      });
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
          return fail(409, {
            inviteMessage:
              'That account was just created by someone else. Invite again to add this restaurant.'
          });
        }
        console.error(
          `admin: creating owner failed: ${apiErrorCode(e) ?? (e instanceof Error ? e.message : e)}`
        );
        return fail(500, {
          inviteMessage: "Couldn't create that owner account. Please try again."
        });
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
      console.error(`admin: linking owner failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { inviteMessage: "Couldn't link that owner to the restaurant." });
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
  },

  /**
   * Take a restaurant away from an owner: deletes the one `restaurant_member`
   * row and nothing else. The account and its sessions stay; `requireMembership`
   * re-checks the pair on every request.
   */
  removeOwner: async (event) => {
    const row = await findRestaurant(event.params.id);
    if (!row) error(404, 'Restaurant not found');

    const userId = (await event.request.formData()).get('userId')?.toString() ?? '';
    const [member] = await db
      .select({ role: user.role, email: user.email })
      .from(restaurantMember)
      .innerJoin(user, eq(user.id, restaurantMember.userId))
      .where(and(eq(restaurantMember.userId, userId), eq(restaurantMember.restaurantId, row.id)))
      .limit(1);

    // Already gone is the outcome asked for, not a failure.
    if (!member) return { removed: true as const };
    // `removeMessage`, not `message`, which the page renders inside the settings form.
    if (member.role !== 'owner') {
      return fail(400, {
        removeMessage: 'Only owners can be removed here.'
      });
    }

    await db
      .delete(restaurantMember)
      .where(and(eq(restaurantMember.userId, userId), eq(restaurantMember.restaurantId, row.id)));
    return { removed: true as const, email: member.email };
  }
};
