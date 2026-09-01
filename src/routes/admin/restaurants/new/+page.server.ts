import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { LOGO_ACCEPT_ATTR, deleteLogo, putLogo } from '$lib/server/logos';
import { ensureBirthdayCampaign, ensureWelcomeCampaign } from '$lib/server/offers';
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
    const form = parseRestaurantForm(formData, { includeSlug: true });
    if (form.message) return fail(400, { values: form.values, message: form.message });

    const bucket = event.platform?.env.UPLOADS;
    if (form.logo.status === 'ok' && !bucket) {
      return fail(500, { values: form.values, message: 'Uploads are not configured.' });
    }

    // Upload before the insert, so a saved row never points at a logo that was
    // never stored. The reverse — an object with no row — is cleaned up below.
    const newLogo = form.logo.status === 'ok' ? form.logo : null;
    if (newLogo && bucket) {
      try {
        await putLogo(bucket, newLogo);
      } catch (e) {
        console.error(`admin: uploading logo failed: ${e instanceof Error ? e.message : e}`);
        return fail(500, { values: form.values, message: "Couldn't upload that logo." });
      }
    }

    // The welcome text and its promo code belong to the restaurant's welcome
    // campaign, not to the restaurant row.
    const { offerDescription, welcomePromoCode, ...restaurantColumns } = form.parsed;

    let created;
    try {
      [created] = await db
        .insert(restaurant)
        .values({ ...restaurantColumns, logoKey: newLogo?.key ?? null })
        .returning({ id: restaurant.id });
    } catch (e) {
      // No row will reference this upload, and a duplicate slug is an ordinary
      // mistake to make twice — without this, each retry leaves an object in R2
      // that nothing points at and nothing will ever collect.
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
      // A restaurant that can't issue its welcome offer is worse than no
      // restaurant: its signup page would 500 for every guest. There are no
      // transactions here, so undo the parts that did land.
      console.error(
        `admin: creating welcome campaign failed: ${e instanceof Error ? e.message : e}`
      );
      await db.delete(restaurant).where(eq(restaurant.id, created.id));
      if (newLogo && bucket) await deleteLogo(bucket, newLogo.key);
      return fail(500, { values: form.values, message: "Couldn't create that restaurant." });
    }

    try {
      // Deliberately its own try, and deliberately not fatal. The birthday
      // campaign sends on its own schedule, so a restaurant without one is
      // merely missing a feature until the next save — unlike the welcome
      // campaign above, whose absence 500s the signup page. Undoing a perfectly
      // good restaurant over it would be the wrong trade, and the edit form's
      // self-heal picks it up on the next save — as a *draft*, so a restaurant
      // that lands here is one whose owner has to switch the automation on. The
      // rare error path erring towards not sending is the right way round; it
      // is the reason to read this log line rather than ignore it.
      //
      // It opens on the welcome offer's own text: the admin typed that for this
      // restaurant a moment ago, which makes it a better first birthday offer
      // than any sentence we could write for every restaurant — and it is
      // already short enough for a text, which our own wording was not. The
      // promo code is deliberately *not* copied; a code minted for the welcome
      // offer is not one this campaign may spend.
      await ensureBirthdayCampaign(created.id, { description: offerDescription });
    } catch (e) {
      console.error(
        `admin: creating birthday campaign failed: ${e instanceof Error ? e.message : e}`
      );
    }

    redirect(303, `/admin/restaurants/${created.id}?created=1`);
  }
};
