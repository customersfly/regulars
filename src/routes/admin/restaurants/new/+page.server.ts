import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { restaurant } from '#lib/server/db/schema.js';
import { ensureAutomations } from '#lib/server/automations.js';
import { isPlacesConfigured } from '#lib/server/places.js';
import { parseRestaurantForm } from '#lib/server/restaurant-form.js';
import { slugProblem } from '#lib/server/validation.js';
import {
  deleteUpload,
  LOGO_ACCEPT_ATTR,
  putUpload,
  uploadsConfigured
} from '#lib/server/uploads.js';
import { logError } from '#lib/server/log.js';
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

    const logo = form.logo.status === 'ok' ? form.logo : null;
    if (logo && !uploadsConfigured()) return fail(500, { message: 'Uploads are not configured.' });

    // Stored before the insert, so a saved row never points at a logo that was never stored.
    if (logo) {
      try {
        await putUpload(logo);
      } catch (e) {
        logError('admin: uploading logo failed', e);
        return fail(500, { message: "Couldn't upload that logo." });
      }
    }
    // No transactions on neon-http: each later failure undoes what landed by hand.
    const discardLogo = async () => {
      if (logo) await deleteUpload(logo.key);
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
