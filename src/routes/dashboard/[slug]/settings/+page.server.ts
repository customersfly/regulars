import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { LOGO_ACCEPT_ATTR, readLogoUpload } from '$lib/server/logos';
import { requireMembership } from '$lib/server/membership';
import { removeUpload, replaceUpload } from '$lib/server/uploads';
import { EMAIL_RE, isHttpUrl } from '$lib/server/validation';
import { redeemsOnline, modeOf } from '$lib/redemption';
import { DEFAULT_GUEST_ACCENT, GUEST_ACCENTS, parseGuestAccent } from '$lib/guest-accent';
import type { Actions, PageServerLoad } from './$types';

/**
 * The owner's own settings: logo, ordering site, reply-to address, ink. The
 * provisioning facts (name, address, review link) stay with the admin form.
 */
export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  return {
    restaurantName: rest.name,
    slug: rest.slug,
    logoKey: rest.logoKey,
    /** Read-only here: the mode changes what every link already in inboxes does. */
    redemption: modeOf(rest.redemption),
    orderingUrl: rest.orderingUrl ?? '',
    contactEmail: rest.contactEmail ?? '',
    /** The guest paper's ink; null is the house amber (`$lib/guest-accent`). */
    accent: parseGuestAccent(rest.accent),
    accents: GUEST_ACCENTS,
    /** The From address on every guest email. Not a secret. */
    sendingAddress: env.EMAIL_FROM ?? '',
    logoAccept: LOGO_ACCEPT_ATTR
  };
};

export const actions: Actions = {
  // Each action re-checks the membership named in the URL; a POST runs no parent load.

  /** Validation matches the admin form: required when the mode has an online door, http(s) when present. */
  saveOrderingUrl: async (event) => {
    const rest = await requireMembership(event, event.params.slug);
    const orderingUrl = (
      (await event.request.formData()).get('orderingUrl')?.toString() ?? ''
    ).trim();

    if (!orderingUrl && redeemsOnline(modeOf(rest.redemption))) {
      return fail(400, {
        orderingMessage: 'Please enter the link to your online ordering site.'
      });
    }
    if (orderingUrl && !isHttpUrl(orderingUrl)) {
      return fail(400, {
        orderingMessage: 'The ordering site link must be a full http(s) address.'
      });
    }

    try {
      await db
        .update(restaurant)
        .set({ orderingUrl: orderingUrl || null })
        .where(eq(restaurant.id, rest.id));
    } catch (e) {
      console.error(`settings: saving ordering site failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { orderingMessage: "Couldn't save that link just now." });
    }
    return { orderingSaved: true as const };
  },

  /**
   * `Reply-To` on every guest email. Clearing is allowed on purpose: an empty
   * contact email is a state `setupGaps` and the templates already handle.
   */
  saveContactEmail: async (event) => {
    const rest = await requireMembership(event, event.params.slug);
    const contactEmail = ((await event.request.formData()).get('contactEmail')?.toString() ?? '')
      .trim()
      .toLowerCase();

    if (contactEmail && !EMAIL_RE.test(contactEmail)) {
      return fail(400, { contactMessage: 'Please enter a valid email address.' });
    }

    try {
      await db
        .update(restaurant)
        .set({ contactEmail: contactEmail || null })
        .where(eq(restaurant.id, rest.id));
    } catch (e) {
      console.error(`settings: saving contact email failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { contactMessage: "Couldn't save that address just now." });
    }
    return { contactSaved: true as const, cleared: contactEmail === '' };
  },

  /**
   * Only a key `GUEST_ACCENTS` knows is stored, never a posted colour: every ink
   * there is measured for AA on the guest cream. The house amber stores null.
   */
  saveAccent: async (event) => {
    const rest = await requireMembership(event, event.params.slug);
    const accent = parseGuestAccent((await event.request.formData()).get('accent')?.toString());
    if (!accent) return fail(400, { accentMessage: 'Please choose one of the inks shown.' });

    try {
      await db
        .update(restaurant)
        .set({ accent: accent === DEFAULT_GUEST_ACCENT ? null : accent })
        .where(eq(restaurant.id, rest.id));
    } catch (e) {
      console.error(`settings: saving accent failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { accentMessage: "Couldn't save that just now." });
    }
    return { accentSaved: true as const };
  },

  /** `replaceUpload`'s order: a failure part-way never leaves the row naming a logo already gone. */
  uploadLogo: async (event) => {
    const rest = await requireMembership(event, event.params.slug);
    const upload = readLogoUpload((await event.request.formData()).get('logo'));
    if (upload.status === 'none') return fail(400, { message: 'Choose an image first.' });
    if (upload.status === 'invalid') return fail(400, { message: upload.message });

    const bucket = event.platform?.env.UPLOADS;
    if (!bucket) return fail(500, { message: 'Uploads are not configured.' });

    const failed = await replaceUpload(
      bucket,
      upload,
      () => db.update(restaurant).set({ logoKey: upload.key }).where(eq(restaurant.id, rest.id)),
      rest.logoKey
    );
    if (failed === 'store') return fail(500, { message: "Couldn't upload that logo just now." });
    if (failed === 'point') return fail(500, { message: "Couldn't save that logo just now." });
    return { uploaded: true as const };
  },

  removeLogo: async (event) => {
    const rest = await requireMembership(event, event.params.slug);
    if (!rest.logoKey) return { removed: true as const };

    const removed = await removeUpload(event.platform?.env.UPLOADS, rest.logoKey, () =>
      db.update(restaurant).set({ logoKey: null }).where(eq(restaurant.id, rest.id))
    );
    if (!removed) return fail(500, { message: "Couldn't remove the logo just now." });
    return { removed: true as const };
  }
};
