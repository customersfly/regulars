import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { LOGO_ACCEPT_ATTR, deleteLogo, putLogo } from '$lib/server/logos';
import {
  ensureBirthdayCampaign,
  ensureReferralCampaign,
  ensureWelcomeCampaign
} from '$lib/server/offers';
import { REFERRAL_DEFAULTS } from '$lib/server/referrals';
import { isPlacesConfigured } from '$lib/server/places';
import { parseRestaurantForm } from '$lib/server/restaurant-form';
import { uniqueViolationConstraint } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
  placesEnabled: isPlacesConfigured(),
  timezones: Intl.supportedValuesOf('timeZone'),
  logoAccept: LOGO_ACCEPT_ATTR
});

export const actions: Actions = {
  default: async (event) => {
    const formData = await event.request.formData();
    const form = parseRestaurantForm(formData);
    if (form.message) return fail(400, { values: form.values, message: form.message });

    const bucket = event.platform?.env.UPLOADS;
    if (form.logo.status === 'ok' && !bucket) {
      return fail(500, { values: form.values, message: 'Uploads are not configured.' });
    }

    // Upload before the insert, so a saved row never points at a logo that was never stored.
    const newLogo = form.logo.status === 'ok' ? form.logo : null;
    if (newLogo && bucket) {
      try {
        await putLogo(bucket, newLogo);
      } catch (e) {
        console.error(`admin: uploading logo failed: ${e instanceof Error ? e.message : e}`);
        return fail(500, { values: form.values, message: "Couldn't upload that logo." });
      }
    }

    // The welcome text and promo code belong to the welcome campaign, not the restaurant row.
    const { offerDescription, welcomePromoCode, ...restaurantColumns } = form.parsed;

    let created;
    try {
      [created] = await db
        .insert(restaurant)
        .values({ ...restaurantColumns, logoKey: newLogo?.key ?? null })
        .returning({ id: restaurant.id });
    } catch (e) {
      // No row will reference this upload; nothing else would ever collect it.
      if (newLogo && bucket) await deleteLogo(bucket, newLogo.key);

      if (uniqueViolationConstraint(e) !== null) {
        return fail(409, {
          values: form.values,
          message: 'That signup URL is already taken. Choose another.'
        });
      }
      console.error(`admin: creating restaurant failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { values: form.values, message: "Couldn't create that restaurant." });
    }

    try {
      await ensureWelcomeCampaign(created.id, {
        description: offerDescription,
        promoCode: welcomePromoCode
      });
    } catch (e) {
      // A restaurant without a welcome offer 500s its signup page. No
      // transactions here, so undo the parts that did land.
      console.error(
        `admin: creating welcome campaign failed: ${e instanceof Error ? e.message : e}`
      );
      await db.delete(restaurant).where(eq(restaurant.id, created.id));
      if (newLogo && bucket) await deleteLogo(bucket, newLogo.key);
      return fail(500, { values: form.values, message: "Couldn't create that restaurant." });
    }

    try {
      // Not fatal: a missing birthday campaign is a feature the settings
      // save's self-heal fills in later, as a draft. It opens on the welcome
      // text; the promo code is deliberately not copied.
      await ensureBirthdayCampaign(created.id, { description: offerDescription });
    } catch (e) {
      console.error(
        `admin: creating birthday campaign failed: ${e instanceof Error ? e.message : e}`
      );
    }

    try {
      // Not fatal either. Created switched off, with the default reward ready:
      // turning it on is agreed with the restaurant, which has to honour it.
      await ensureReferralCampaign(created.id, { description: REFERRAL_DEFAULTS.description });
    } catch (e) {
      console.error(
        `admin: creating referral campaign failed: ${e instanceof Error ? e.message : e}`
      );
    }

    redirect(303, `/admin/restaurants/${created.id}?created=1`);
  }
};
