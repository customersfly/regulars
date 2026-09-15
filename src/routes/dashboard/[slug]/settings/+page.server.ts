import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { LOGO_ACCEPT_ATTR, deleteLogo, putLogo, readLogoUpload } from '$lib/server/logos';
import { requireMembership } from '$lib/server/membership';
import { EMAIL_RE, isHttpUrl } from '$lib/server/validation';
import { parseRedemption, redeemsOnline } from '$lib/redemption';
import { DEFAULT_GUEST_ACCENT, GUEST_ACCENTS, parseGuestAccent } from '$lib/guest-accent';
import type { Actions, PageServerLoad } from './$types';

/**
 * The owner's own settings: the logo, the ordering site every guest offer link
 * redirects to, and the address guest replies go to — the things a restaurant
 * will want to change without asking us. The rest of the restaurant record
 * (name, postal address, review link) stays with the admin form, which is
 * where it was provisioned from.
 *
 * `requireMembership` returns the full row, which is where `orderingUrl` comes
 * from — the dashboard layout exposes the id, name, slug, `logoKey` and whether
 * the restaurant is paused, and nothing else.
 */
export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  return {
    restaurantName: rest.name,
    slug: rest.slug,
    logoKey: rest.logoKey,
    /**
     * Read-only here: the mode changes what every link already in guests'
     * inboxes does, so it is set by us at provisioning and the page only says
     * which it is. Carried as the column's string; the template compares it
     * to the literal modes.
     */
    redemption: rest.redemption,
    orderingUrl: rest.orderingUrl ?? '',
    contactEmail: rest.contactEmail ?? '',
    /** The guest paper's ink; null is the house amber (`$lib/guest-accent`). */
    accent: parseGuestAccent(rest.accent),
    accents: GUEST_ACCENTS,
    /**
     * The address every guest email is sent *from*, so the page can show the
     * pair rather than describe it. Not a secret — it is the From header on
     * mail we send to strangers — and read here rather than hardcoded so a
     * deployment that changes it does not leave the page lying about it.
     */
    sendingAddress: env.EMAIL_FROM ?? '',
    logoAccept: LOGO_ACCEPT_ATTR
  };
};

export const actions: Actions = {
  /**
   * The ordering site. The online door of every guest's /go/{token} link
   * lands here, so the validation matches the admin form exactly: required
   * whenever the restaurant's mode has that door, absolute http(s) whenever
   * present. Each action re-checks the membership named in the URL; a POST
   * runs no parent load.
   */
  saveOrderingUrl: async (event) => {
    const rest = await requireMembership(event, event.params.slug);
    const orderingUrl = (
      (await event.request.formData()).get('orderingUrl')?.toString() ?? ''
    ).trim();

    if (!orderingUrl && redeemsOnline(parseRedemption(rest.redemption) ?? 'online')) {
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
   * Where guest replies land — `Reply-To` on every email we send on the
   * restaurant's behalf.
   *
   * Validated exactly like the admin form: lower-cased, `EMAIL_RE`, and blank
   * clears it. **Clearing is allowed on purpose.** An empty contact email is a
   * real state the rest of the system already handles — `setupGaps` lists it
   * as a gap and the templates simply omit the header — so refusing it here
   * would invent a requirement the admin form does not have, and would trap an
   * owner who typed the wrong address into keeping it. What the page owes
   * instead is saying plainly what an empty one costs, which it does.
   *
   * Each action re-checks the membership named in the URL; a POST runs no
   * parent load.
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
    // Which way it went, so the page can say "replies now go to …" or "guest
    // replies now reach nobody" rather than one word for two outcomes.
    return { contactSaved: true as const, cleared: contactEmail === '' };
  },

  /**
   * The ink the guest pages are printed in. Only a key `GUEST_ACCENTS` knows is
   * stored — never a posted colour — because every ink there is measured to hold
   * AA as small text on the guest cream, and a free value could not promise that.
   * Choosing the house amber stores null, so "never chose" and "chose the
   * default" are one state rather than two that look identical.
   *
   * Each action re-checks the membership named in the URL; a POST runs no
   * parent load.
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
   * Back to no logo: the signup page and new emails show the monogram, and
   * emails already sent a blank where the logo was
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
