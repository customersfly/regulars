import { fail, redirect } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { LOGO_ACCEPT_ATTR, putLogo } from '$lib/server/logos';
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

    // Upload before the insert: an orphaned object costs nothing, whereas a row
    // pointing at a logo that was never stored renders a broken image.
    if (form.logo.status === 'ok' && bucket) await putLogo(bucket, form.logo);

    let created;
    try {
      [created] = await db
        .insert(restaurant)
        .values({
          ...form.parsed,
          logoKey: form.logo.status === 'ok' ? form.logo.key : null
        })
        .returning({ id: restaurant.id });
    } catch (e) {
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
