import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { LOGO_ACCEPT_ATTR, deleteLogo, putLogo, readLogoUpload } from '$lib/server/logos';
import { requireMembership } from '$lib/server/membership';
import type { Actions, PageServerLoad } from './$types';

/**
 * The owner's own settings. Today that is the logo alone — the one piece of
 * branding a restaurant will want to change without asking us, since it is on
 * the signup page and at the top of every email their guests receive. The rest
 * of the restaurant record (name, address, review link, average check) stays
 * with the admin form, which is where it was provisioned from.
 *
 * `requireMembership` returns the full row, which is where `logoKey` comes
 * from — the dashboard layout exposes only id, name and slug.
 */
export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  return {
    restaurantName: rest.name,
    slug: rest.slug,
    logoKey: rest.logoKey,
    logoAccept: LOGO_ACCEPT_ATTR
  };
};

export const actions: Actions = {
  /**
   * Upload or replace the logo. The same three steps, in the same order, as
   * the admin `save` action: store the new object, point the row at it, and
   * only then delete the old one — so a failure part-way can never leave the
   * restaurant referencing a logo that is already gone. Deleting the old
   * object is safe for mail already sent, because emails link `/{slug}/logo`,
   * not the object — they show the new logo from here on. Each action
   * re-checks the membership named in the URL; a POST runs no parent load.
   */
  uploadLogo: async (event) => {
    const rest = await requireMembership(event, event.params.slug);
    const upload = readLogoUpload((await event.request.formData()).get('logo'));
    if (upload.status === 'none') return fail(400, { message: 'Choose an image first.' });
    if (upload.status === 'invalid') return fail(400, { message: upload.message });

    const bucket = event.platform?.env.UPLOADS;
    if (!bucket) return fail(500, { message: 'Uploads are not configured.' });

    try {
      await putLogo(bucket, upload);
    } catch (e) {
      console.error(`settings: uploading logo failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { message: "Couldn't upload that logo just now." });
    }

    try {
      await db.update(restaurant).set({ logoKey: upload.key }).where(eq(restaurant.id, rest.id));
    } catch (e) {
      console.error(`settings: saving logo failed: ${e instanceof Error ? e.message : e}`);
      // The new object is orphaned, which is cheaper than a row pointing at
      // nothing; best-effort clean-up, never a second error.
      await deleteLogo(bucket, upload.key);
      return fail(500, { message: "Couldn't save that logo just now." });
    }

    await deleteLogo(bucket, rest.logoKey);
    return { uploaded: true as const };
  },

  /**
   * Back to no logo: the signup page shows its generic icon again, new emails
   * their monogram, and emails already sent a blank where the logo was
   * (`/{slug}/logo` serves a transparent pixel). Row first, object second,
   * for the same reason.
   */
  removeLogo: async (event) => {
    const rest = await requireMembership(event, event.params.slug);
    if (!rest.logoKey) return { removed: true as const };

    try {
      await db.update(restaurant).set({ logoKey: null }).where(eq(restaurant.id, rest.id));
    } catch (e) {
      console.error(`settings: removing logo failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { message: "Couldn't remove the logo just now." });
    }

    const bucket = event.platform?.env.UPLOADS;
    if (bucket) await deleteLogo(bucket, rest.logoKey);
    return { removed: true as const };
  }
};
