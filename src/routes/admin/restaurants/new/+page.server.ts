import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { ensureAutomations } from '$lib/server/automations';
import { isPlacesConfigured } from '$lib/server/places';
import { parseRestaurantForm } from '$lib/server/restaurant-form';
import { slugProblem } from '$lib/server/validation';
import { deleteUpload, LOGO_ACCEPT_ATTR, putUpload } from '$lib/server/uploads';
import { logError } from '$lib/server/log';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
  placesEnabled: isPlacesConfigured(),
  timezones: Intl.supportedValuesOf('timeZone'),
  logoAccept: LOGO_ACCEPT_ATTR
});

export const actions: Actions = {
  default: async (event) => {
    const form = parseRestaurantForm(await event.request.formData());
    if (form.message) {
      // A refused slug is named, so the page can put the message by its field
      // on step one; the browser has already checked its shape, so this is the
      // reserved list.
      const rejectedSlug =
        form.message === slugProblem(form.parsed.slug) ? form.parsed.slug : undefined;
      return fail(400, { message: form.message, rejectedSlug });
    }

    const bucket = event.platform?.env.UPLOADS;
    const logo = form.logo.status === 'ok' ? form.logo : null;
    if (logo && !bucket) return fail(500, { message: 'Uploads are not configured.' });

    // Stored before the insert, so a saved row never points at a logo that was never stored.
    if (logo && bucket) {
      try {
        await putUpload(bucket, logo);
      } catch (e) {
        logError('admin: uploading logo failed', e);
        return fail(500, { message: "Couldn't upload that logo." });
      }
    }
    // No transactions on neon-http: each later failure undoes what landed by hand.
    const discardLogo = async () => {
      if (logo && bucket) await deleteUpload(bucket, logo.key);
    };

    // The welcome text and promo code belong to the welcome campaign, not the restaurant row.
    const { offerDescription, welcomePromoCode, ...columns } = form.parsed;

    let created: { id: string } | undefined;
    try {
      [created] = await db
        .insert(restaurant)
        .values({ ...columns, logoKey: logo?.key ?? null })
        .onConflictDoNothing()
        .returning({ id: restaurant.id });
    } catch (e) {
      logError('admin: creating restaurant failed', e);
      await discardLogo();
      return fail(500, { message: "Couldn't create that restaurant." });
    }
    // The slug is the only unique column a new row can collide on.
    if (!created) {
      await discardLogo();
      return fail(409, {
        message: 'That signup URL is already taken. Choose another.',
        rejectedSlug: form.parsed.slug
      });
    }

    try {
      await ensureAutomations(created.id, {
        description: offerDescription,
        promoCode: welcomePromoCode
      });
    } catch (e) {
      // A restaurant without a welcome offer 500s its signup page.
      logError('admin: creating automations failed', e);
      await db.delete(restaurant).where(eq(restaurant.id, created.id));
      await discardLogo();
      return fail(500, { message: "Couldn't create that restaurant." });
    }

    redirect(303, `/admin/restaurants/${created.id}`);
  }
};
