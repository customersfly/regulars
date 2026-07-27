import { fail, redirect } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { LOGO_ACCEPT_ATTR, deleteLogo, putLogo } from '$lib/server/logos';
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

    let created;
    try {
      [created] = await db
        .insert(restaurant)
        .values({ ...form.parsed, logoKey: newLogo?.key ?? null })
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

    redirect(303, `/admin/restaurants/${created.id}?created=1`);
  }
};
