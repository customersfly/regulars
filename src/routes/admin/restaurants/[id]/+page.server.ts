import { error, fail } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer, restaurant, restaurantMember, user } from '$lib/server/db/schema';
import { LOGO_ACCEPT_ATTR, deleteLogo, putLogo } from '$lib/server/logos';
import {
  BIRTHDAY_OFFER_DEFAULT,
  ensureBirthdayCampaign,
  ensureWelcomeCampaign,
  findBirthdayCampaign,
  findWelcomeCampaign
} from '$lib/server/offers';
import { isPlacesConfigured } from '$lib/server/places';
import { qrSvg } from '$lib/server/qr';
import { parseRestaurantForm } from '$lib/server/restaurant-form';
import { countFailedSends } from '$lib/server/retries';
import { setupGaps } from '$lib/server/setup-state';
import { staffEmailFor } from '$lib/server/staff';
import type { Actions, PageServerLoad } from './$types';

async function findRestaurant(id: string) {
  const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id)).limit(1);
  return row;
}

export const load: PageServerLoad = async (event) => {
  const row = await findRestaurant(event.params.id);
  if (!row) error(404, 'Restaurant not found');

  const [members, [issued], welcome, failedSends] = await Promise.all([
    db
      .select({ id: user.id, email: user.email, name: user.name, role: user.role })
      .from(restaurantMember)
      .innerJoin(user, eq(user.id, restaurantMember.userId))
      .where(eq(restaurantMember.restaurantId, row.id))
      .orderBy(asc(user.email)),
    // The code prefix is baked into every code already issued, so changing it
    // afterwards would leave existing codes unexplainable.
    db.select({ id: offer.id }).from(offer).where(eq(offer.restaurantId, row.id)).limit(1),
    findWelcomeCampaign(row.id),
    countFailedSends(row.id)
  ]);

  const signupUrl = `${event.url.origin}/${row.slug}/vip`;
  const owners = members.filter((m) => m.role === 'owner');
  const hasStaffCredential = members.some((m) => m.role === 'staff');

  return {
    // The form edits the welcome text as though it were a restaurant field;
    // it lives on the welcome campaign's template.
    restaurant: { ...row, offerDescription: welcome?.description ?? '' },
    owners,
    staffEmail: staffEmailFor(row.slug),
    hasStaffCredential,
    // The same call the list makes, so the two pages can never reach different
    // verdicts about whether this restaurant is ready.
    setup: setupGaps({ ...row, hasOwner: owners.length > 0, hasStaffCredential }),
    hasIssuedOffers: Boolean(issued),
    signupUrl,
    qrSvg: qrSvg(signupUrl),
    failedSends,
    placesEnabled: isPlacesConfigured(),
    timezones: Intl.supportedValuesOf('timeZone'),
    logoAccept: LOGO_ACCEPT_ATTR
  };
};

export const actions: Actions = {
  save: async (event) => {
    const row = await findRestaurant(event.params.id);
    if (!row) error(404, 'Restaurant not found');

    // Whether the prefix is locked has to be known before parsing, since the
    // form omits a disabled input entirely.
    const [issued] = await db
      .select({ id: offer.id })
      .from(offer)
      .where(eq(offer.restaurantId, row.id))
      .limit(1);

    const formData = await event.request.formData();
    const form = parseRestaurantForm(formData, {
      includeSlug: false,
      existingSlug: row.slug,
      lockedCodePrefix: issued ? row.codePrefix : undefined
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

    // The welcome text is stored on the welcome campaign's template.
    const { offerDescription, ...restaurantColumns } = form.parsed;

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
      // signup page and a fixed one.
      await ensureWelcomeCampaign(row.id, { description: offerDescription });
    } catch (e) {
      // The restaurant row is already committed and there is no transaction to
      // roll it back (neon-http has none). Undoing it here would be worse than
      // the partial write: the old values could overwrite a concurrent edit by
      // another admin. So report what actually happened instead of claiming
      // nothing saved — this call is idempotent, so saving again finishes it.
      console.error(
        `admin: saving welcome offer failed: ${e instanceof Error ? e.message : e}`
      );
      return fail(500, {
        values: form.values,
        message:
          "The restaurant details were saved, but the welcome offer text wasn't. Please save again."
      });
    }

    try {
      // The birthday draft, for restaurants provisioned before it existed.
      //
      // Guarded by a lookup rather than left to the upsert: `ensureCampaign`
      // writes the description it is given, so calling it unconditionally here
      // would overwrite an owner's own birthday wording with the default every
      // time an admin saved anything else on this page. This form has no
      // birthday field, so it has no business writing that text at all — it is
      // only here to create what is missing.
      //
      // Non-fatal for the same reason as at creation: a missing draft breaks
      // nothing a guest can see.
      if (!(await findBirthdayCampaign(row.id))) {
        await ensureBirthdayCampaign(row.id, { description: BIRTHDAY_OFFER_DEFAULT });
      }
    } catch (e) {
      console.error(`admin: birthday draft self-heal failed: ${e instanceof Error ? e.message : e}`);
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
  }
};
