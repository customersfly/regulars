import { invalid, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { form } from '$app/server';
import { requireAdmin } from '#lib/server/access.js';
import { db } from '#lib/server/db/index.js';
import { restaurant } from '#lib/server/db/schema.js';
import { ensureAutomations } from '#lib/server/automations.js';
import { restaurantForm } from '#lib/server/restaurant-form.js';
import { deleteUpload, putUpload, readLogoUpload, uploadsConfigured } from '#lib/server/uploads.js';
import { redeemsOnline } from '#lib/redemption.js';
import { logError } from '#lib/server/log.js';

/**
 * Provisions a restaurant from the three-step form. A field's refusal comes
 * back on its field (a reserved or taken signup URL on `slug`, which the page
 * shows on step one); a failure of the request as a whole is a form-level issue.
 */
export const createRestaurant = form(restaurantForm, async (fields, issue) => {
  requireAdmin();

  // Required whenever the offer has an online door; in-store-only may leave it empty.
  if (redeemsOnline(fields.redemption) && !fields.orderingUrl) {
    invalid(issue.orderingUrl("Please enter the link to the restaurant's online ordering site."));
  }

  const upload = readLogoUpload(fields.logo ?? null);
  if (upload.status === 'invalid') invalid(issue.logo(upload.message));
  const logo = upload.status === 'ok' ? upload : null;
  if (logo && !uploadsConfigured()) invalid('Uploads are not configured.');

  // Stored before the insert, so a saved row never points at a logo that was never stored.
  if (logo) {
    try {
      await putUpload(logo);
    } catch (e) {
      logError('admin: uploading logo failed', e);
      invalid("Couldn't upload that logo.");
    }
  }
  // No transactions on neon-http: each later failure undoes what landed by hand.
  const discardLogo = async () => {
    if (logo) await deleteUpload(logo.key);
  };

  // The welcome text and promo code belong to the welcome campaign, not the restaurant row.
  const { offerDescription, welcomePromoCode, logo: _file, ...columns } = fields;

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
    invalid("Couldn't create that restaurant.");
  }
  // The slug is the only unique column a new row can collide on.
  if (!created) {
    await discardLogo();
    invalid(issue.slug('That signup URL is already taken. Choose another.'));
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
    invalid("Couldn't create that restaurant.");
  }

  redirect(303, `/admin/restaurants/${created.id}`);
});
