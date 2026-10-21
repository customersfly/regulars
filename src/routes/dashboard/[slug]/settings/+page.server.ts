import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { LOGO_ACCEPT_ATTR, readLogoUpload, removeUpload, replaceUpload } from '$lib/server/uploads';
import { restaurantOf } from '$lib/server/access';
import { EMAIL_RE, isHttpUrl, formText } from '$lib/server/validation';
import { toE164 } from '$lib/server/sms/phone';
import { formatPhone } from '$lib/format';
import { redeemsOnline } from '$lib/redemption';
import { DEFAULT_GUEST_ACCENT, GUEST_ACCENTS, parseGuestAccent } from '$lib/guest-accent';
import { logError } from '$lib/server/log';
import { PALETTE, emailInk } from '$lib/server/email/templates/layout';
import type { Actions, PageServerLoad } from './$types';

/**
 * The owner's own settings: logo, ordering site and phone, reply-to address, ink. The
 * provisioning facts (name, address, review link) stay with the admin form.
 * The name, slug and logo come from the layout's `restaurant`.
 */
export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event);
  return {
    /** Read-only here: the mode changes what every link already in inboxes does. */
    redemption: rest.redemption,
    orderingUrl: rest.orderingUrl ?? '',
    /** As a person reads it; the save parses it back to E.164. Empty means no call door. */
    orderingPhone: rest.orderingPhone ? formatPhone(rest.orderingPhone) : '',
    contactEmail: rest.contactEmail ?? '',
    /** The guest paper's ink; null is the house amber (`$lib/guest-accent`). */
    accent: parseGuestAccent(rest.accent),
    accents: GUEST_ACCENTS,
    /** The From address on every guest email. Not a secret. */
    sendingAddress: env.EMAIL_FROM ?? '',
    logoAccept: LOGO_ACCEPT_ATTR,
    // The email preview's colours: the mail's own hex palette, which is light in every theme.
    email: {
      canvas: PALETTE.canvas,
      card: PALETTE.card,
      hairline: PALETTE.hairline,
      text: PALETTE.ink,
      muted: PALETTE.muted,
      ...emailInk(rest.accent)
    }
  };
};

/** The columns this page writes: the owner's own, never a provisioning fact. */
type OwnerColumns = Partial<
  Pick<
    typeof restaurant.$inferInsert,
    'orderingUrl' | 'orderingPhone' | 'contactEmail' | 'accent' | 'logoKey'
  >
>;

const writeColumns = (id: string, values: OwnerColumns) =>
  db.update(restaurant).set(values).where(eq(restaurant.id, id));

/** One field's save, false when the write failed; the action words the refusal. */
async function saveField(id: string, values: OwnerColumns, what: string): Promise<boolean> {
  try {
    await writeColumns(id, values);
    return true;
  } catch (e) {
    logError(`settings: saving ${what} failed`, e);
    return false;
  }
}

export const actions: Actions = {
  // Each action re-checks the membership named in the URL; a POST runs no parent load.

  /** Validation matches the admin form: required when the mode has an online door, http(s) when present. */
  saveOrderingUrl: async (event) => {
    const rest = restaurantOf(event);
    const orderingUrl = formText(await event.request.formData(), 'orderingUrl');

    if (!orderingUrl && redeemsOnline(rest.redemption)) {
      return fail(400, {
        orderingMessage: 'Please enter the link to your online ordering site.'
      });
    }
    if (orderingUrl && !isHttpUrl(orderingUrl)) {
      return fail(400, {
        orderingMessage: 'The ordering site link must be a full http(s) address.'
      });
    }

    if (!(await saveField(rest.id, { orderingUrl: orderingUrl || null }, 'ordering site'))) {
      return fail(500, { orderingMessage: "Couldn't save that link just now." });
    }
    return { orderingSaved: true as const };
  },

  /**
   * The call door's number, stored as E.164. Optional in every mode: clearing
   * it takes the door off every link. Its own action, not a field of the
   * ordering-site form, so a save of one never clears the other.
   */
  saveOrderingPhone: async (event) => {
    const rest = restaurantOf(event);
    const typed = formText(await event.request.formData(), 'orderingPhone');
    const orderingPhone = toE164(typed);

    if (typed && !orderingPhone) {
      return fail(400, {
        phoneMessage:
          'Please enter a valid phone number. Include the country code if you’re outside the US.'
      });
    }

    if (!(await saveField(rest.id, { orderingPhone }, 'ordering phone'))) {
      return fail(500, { phoneMessage: "Couldn't save that number just now." });
    }
    return { phoneSaved: true as const, cleared: orderingPhone === null };
  },

  /**
   * `Reply-To` on every guest email. Clearing is allowed on purpose: an empty
   * contact email is a state `setupGaps` and the templates already handle.
   */
  saveContactEmail: async (event) => {
    const rest = restaurantOf(event);
    const contactEmail = formText(await event.request.formData(), 'contactEmail').toLowerCase();

    if (contactEmail && !EMAIL_RE.test(contactEmail)) {
      return fail(400, { contactMessage: 'Please enter a valid email address.' });
    }

    if (!(await saveField(rest.id, { contactEmail: contactEmail || null }, 'contact email'))) {
      return fail(500, { contactMessage: "Couldn't save that address just now." });
    }
    return { contactSaved: true as const, cleared: contactEmail === '' };
  },

  /**
   * Only a key `GUEST_ACCENTS` knows is stored, never a posted colour: every ink
   * there is measured for AA on the guest cream. The house amber stores null.
   */
  saveAccent: async (event) => {
    const rest = restaurantOf(event);
    const accent = parseGuestAccent(formText(await event.request.formData(), 'accent'));
    if (!accent) return fail(400, { accentMessage: 'Please choose one of the inks shown.' });

    const stored = accent === DEFAULT_GUEST_ACCENT ? null : accent;
    if (!(await saveField(rest.id, { accent: stored }, 'accent'))) {
      return fail(500, { accentMessage: "Couldn't save that just now." });
    }
    return { accentSaved: true as const };
  },

  /** `replaceUpload`'s order: a failure part-way never leaves the row naming a logo already gone. */
  uploadLogo: async (event) => {
    const rest = restaurantOf(event);
    const upload = readLogoUpload((await event.request.formData()).get('logo'));
    if (upload.status === 'none') return fail(400, { message: 'Choose an image first.' });
    if (upload.status === 'invalid') return fail(400, { message: upload.message });

    const bucket = event.platform?.env.UPLOADS;
    if (!bucket) return fail(500, { message: 'Uploads are not configured.' });

    const failed = await replaceUpload(
      bucket,
      upload,
      () => writeColumns(rest.id, { logoKey: upload.key }),
      rest.logoKey
    );
    if (failed === 'store') return fail(500, { message: "Couldn't upload that logo just now." });
    if (failed === 'point') return fail(500, { message: "Couldn't save that logo just now." });
    return { uploaded: true as const };
  },

  removeLogo: async (event) => {
    const rest = restaurantOf(event);
    if (!rest.logoKey) return { removed: true as const };

    const removed = await removeUpload(event.platform?.env.UPLOADS, rest.logoKey, () =>
      writeColumns(rest.id, { logoKey: null })
    );
    if (!removed) return fail(500, { message: "Couldn't remove the logo just now." });
    return { removed: true as const };
  }
};
