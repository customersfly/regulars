import { error, fail } from '@sveltejs/kit';
import { and, asc, count, eq } from 'drizzle-orm';
import { apiErrorCode, auth } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { customer, restaurant, restaurantMember, user } from '$lib/server/db/schema';
import { sendEmail } from '$lib/server/email/resend';
import { ownerInviteEmail } from '$lib/server/email/templates/owner-invite';
import { LOGO_ACCEPT_ATTR, deleteLogo, putLogo } from '$lib/server/logos';
import { offerTotals } from '$lib/server/offer-list';
import {
  ensureBirthdayCampaign,
  ensureWelcomeCampaign,
  findBirthdayCampaign,
  findWelcomeCampaign
} from '$lib/server/offers';
import { isPlacesConfigured } from '$lib/server/places';
import { parseRestaurantForm } from '$lib/server/restaurant-form';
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

  const [members, welcome, guests, offers] = await Promise.all([
    db
      .select({ id: user.id, email: user.email, name: user.name, role: user.role })
      .from(restaurantMember)
      .innerJoin(user, eq(user.id, restaurantMember.userId))
      .where(eq(restaurantMember.restaurantId, row.id))
      .orderBy(asc(user.email)),
    findWelcomeCampaign(row.id),
    // The two numbers the overview states, and the reason its record tiles are
    // worth clicking: a restaurant with no guests and one with four hundred
    // are the same page otherwise. Both are single grouped reads on an index
    // this restaurant already has, and both are counted here rather than
    // borrowed from `restaurantActivity`, which scans every restaurant's rows
    // to answer for a list of them.
    db.select({ total: count() }).from(customer).where(eq(customer.restaurantId, row.id)),
    offerTotals(row.id)
  ]);

  const owners = members.filter((m) => m.role === 'owner');

  return {
    // The form edits the welcome text and its promo code as though they were
    // restaurant fields; both live on the welcome campaign's first offer.
    restaurant: {
      ...row,
      offerDescription: welcome?.description ?? '',
      welcomePromoCode: welcome?.promoCode ?? ''
    },
    /**
     * How many offers the welcome sends, so the field can say it is editing
     * the first of several rather than "the" offer (decisions.md §52). The
     * owner's Campaigns page is where the rest are managed.
     */
    welcomeOfferCount: welcome?.offers.length ?? 0,
    owners,
    // The same call the list makes, so the two pages can never reach different
    // verdicts about whether this restaurant is ready.
    setup: setupGaps({ ...row, hasOwner: owners.length > 0 }),
    // The checklist panel lists the settled checks beside the outstanding
    // ones, and `setup` above only carries the outstanding half. A component
    // cannot import `$lib/server`, so the full list travels with the data
    // rather than being written out a second time in the template.
    setupChecks: SETUP_CHECKS,
    // `failedSends` is deliberately not here: the layout above loads it, since
    // its count rides the rail on every one of this restaurant's pages.
    activity: { guests: Number(guests[0]?.total ?? 0), ...offers },
    placesEnabled: isPlacesConfigured(),
    timezones: Intl.supportedValuesOf('timeZone'),
    logoAccept: LOGO_ACCEPT_ATTR
  };
};

export const actions: Actions = {
  save: async (event) => {
    const row = await findRestaurant(event.params.id);
    if (!row) error(404, 'Restaurant not found');

    const formData = await event.request.formData();
    const form = parseRestaurantForm(formData, {
      includeSlug: false,
      existingSlug: row.slug
    });
    if (form.message) return fail(400, { values: form.values, message: form.message });

    const bucket = event.platform?.env.UPLOADS;
    if (form.logo.status === 'ok' && !bucket) {
      return fail(500, { values: form.values, message: 'Uploads are not configured.' });
    }

    const newLogo = form.logo.status === 'ok' ? form.logo : null;
    if (newLogo && bucket) {
      try {
        await putLogo(bucket, newLogo);
      } catch (e) {
        console.error(`admin: uploading logo failed: ${e instanceof Error ? e.message : e}`);
        return fail(500, { values: form.values, message: "Couldn't upload that logo." });
      }
    }

    // The welcome text and its promo code are stored on the welcome
    // campaign's template.
    const { offerDescription, welcomePromoCode, ...restaurantColumns } = form.parsed;

    try {
      await db
        .update(restaurant)
        .set({
          ...restaurantColumns,
          // Neither is editable after creation; parse already resolves them,
          // but pin them here so a crafted post can't smuggle a change.
          slug: row.slug,
          ...(newLogo ? { logoKey: newLogo.key } : {})
        })
        .where(eq(restaurant.id, row.id));
    } catch (e) {
      console.error(`admin: saving restaurant failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { values: form.values, message: "Couldn't save those changes." });
    }

    try {
      // Upsert rather than update: it also repairs a restaurant that somehow
      // lost its welcome campaign, which is the difference between a broken
      // signup page and a fixed one. The promo code is passed explicitly,
      // cleared included — this form shows the field, so an emptied box means
      // "remove the code", never "leave it".
      await ensureWelcomeCampaign(row.id, {
        description: offerDescription,
        promoCode: welcomePromoCode
      });
    } catch (e) {
      // The restaurant row is already committed and there is no transaction to
      // roll it back (neon-http has none). Undoing it here would be worse than
      // the partial write: the old values could overwrite a concurrent edit by
      // another admin. So report what actually happened instead of claiming
      // nothing saved — this call is idempotent, so saving again finishes it.
      console.error(`admin: saving welcome offer failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, {
        values: form.values,
        message:
          "The restaurant details were saved, but the welcome offer text wasn't. Please save again."
      });
    }

    try {
      // The birthday campaign, for restaurants provisioned before it existed.
      //
      // Guarded by a lookup rather than left to the upsert: `ensureCampaign`
      // writes the description it is given, so calling it unconditionally here
      // would overwrite an owner's own birthday wording with the welcome text
      // every time an admin saved anything else on this page. This form has no
      // birthday field, so it has no business writing that text at all — it is
      // only here to create what is missing.
      //
      // **Created as a draft, unlike the one provisioning creates.** A new
      // restaurant ships with this automation on (decisions.md §45); a
      // restaurant that predates the feature has an owner who has never been
      // shown it, and this save is usually about something else entirely — a
      // corrected phone number should not start texting that restaurant's
      // guests at 9am tomorrow. Filling the gap is what this is for; switching
      // it on is the owner's own click.
      //
      // Non-fatal for the same reason as at creation: a missing birthday
      // campaign breaks nothing a guest can see today.
      if (!(await findBirthdayCampaign(row.id))) {
        await ensureBirthdayCampaign(row.id, {
          description: offerDescription,
          statusOnCreate: 'draft'
        });
      }
    } catch (e) {
      console.error(
        `admin: birthday campaign self-heal failed: ${e instanceof Error ? e.message : e}`
      );
    }

    // Only once the row points at the new object, so a failure above can never
    // leave the restaurant referencing a logo we already deleted.
    if (newLogo && bucket) await deleteLogo(bucket, row.logoKey);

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
   *
   * It lives here rather than on the restaurant list because it is the same
   * work as `removeOwner` below, on the same list of people, and every other
   * gap this restaurant has is repaired on this page. There is deliberately no
   * second place to invite from.
   *
   * Failures answer with `inviteMessage`, never `message`: the page renders
   * `message` inside the settings form, where a refused invite would read as a
   * failed save. Same reason `removeOwner` has `removeMessage`.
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

    // An address that already owns somewhere gains a restaurant rather than
    // being refused — the whole point of membership. Only an owner qualifies:
    // an admin already reaches every restaurant.
    const [existing] = await db
      .select({ id: user.id, role: user.role })
      .from(user)
      .where(eq(user.email, email))
      .limit(1);

    if (existing && existing.role !== 'owner') {
      // Named rather than assumed: `role` is nullable, and admins are inserted
      // by hand, so "not an owner" carries no further information on its own.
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
      // Idempotent on purpose: inviting the same owner twice is not an error,
      // it is the admin confirming something already true. The unique index is
      // what makes that safe to say.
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

    // Deliberately not written to the message ledger: that table is the guest
    // delivery history the restaurant sees. This is a one-off provisioning
    // action whose outcome the admin reads in the dialog as it happens, and
    // Resend's own log is the place to go looking afterwards.
    return {
      invited: true as const,
      email,
      // The account exists either way — say so plainly rather than implying the
      // invite is pending when only the email failed.
      emailSent: sent.ok
    };
  },

  /**
   * Take a restaurant away from an owner. The inverse of the invite above, and
   * exactly as narrow: it deletes the one `restaurant_member` row and nothing
   * else. The account stays — an owner may hold other restaurants, and even one
   * left with none is simply an owner with nothing to look at, which inviting
   * them again repairs. Their sessions are not touched either, because they do
   * not need to be: `requireMembership` re-checks the pair on every load and
   * action, so a tab they have open loses the restaurant on its next request.
   *
   * Owners only, guarded on the role rather than assumed: membership rows are
   * only ever created for owners today, but a future non-owner member must not
   * be silently deletable through a button labelled for owners.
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

    // Already gone is the outcome asked for, not a failure — a stale page
    // whose owner another admin removed first should not say it went wrong.
    if (!member) return { removed: true as const };
    // `removeMessage`, not `message`: the page renders `message` inside the
    // settings form, where a failure from this action would read as a failed
    // save. This one gets its own alert beside the Access card's outcome.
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
