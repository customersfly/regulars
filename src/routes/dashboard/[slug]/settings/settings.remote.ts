import * as v from 'valibot';
import { invalid } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { form } from '$app/server';
import { db } from '#lib/server/db/index.js';
import { restaurant } from '#lib/server/db/schema.js';
import {
  readLogoUpload,
  removeUpload,
  replaceUpload,
  uploadsConfigured
} from '#lib/server/uploads.js';
import { ownerRestaurant } from '#lib/server/access.js';
import { EMAIL_RE, isHttpUrl } from '#lib/server/validation.js';
import { redeemsOnline } from '#lib/redemption.js';
import { DEFAULT_GUEST_ACCENT, GUEST_ACCENTS } from '#lib/guest-accent.js';
import { logError } from '#lib/server/log.js';

/**
 * The owner's own settings: ordering site, reply-to address, ink and logo.
 * Each form carries the restaurant's slug as a hidden field and re-authorizes
 * it through `ownerRestaurant`; the hook leaves remote calls to the function.
 */

/** The columns this page writes: the owner's own, never a provisioning fact. */
type OwnerColumns = Partial<
  Pick<typeof restaurant.$inferInsert, 'orderingUrl' | 'contactEmail' | 'accent' | 'logoKey'>
>;

const writeColumns = (id: string, values: OwnerColumns) =>
  db.update(restaurant).set(values).where(eq(restaurant.id, id));

/** One field's save, false when the write failed; the form words the refusal. */
async function saveField(id: string, values: OwnerColumns, what: string): Promise<boolean> {
  try {
    await writeColumns(id, values);
    return true;
  } catch (e) {
    logError(`settings: saving ${what} failed`, e);
    return false;
  }
}

const text = v.pipe(v.string(), v.trim());

/** Validation matches the admin form: required when the mode has an online door, http(s) when present. */
export const saveOrderingUrl = form(
  v.object({ slug: v.string(), orderingUrl: text }),
  async ({ slug, orderingUrl }, issue) => {
    const rest = await ownerRestaurant(slug);

    if (!orderingUrl && redeemsOnline(rest.redemption)) {
      invalid(issue.orderingUrl('Please enter the link to your online ordering site.'));
    }
    if (orderingUrl && !isHttpUrl(orderingUrl)) {
      invalid(issue.orderingUrl('The ordering site link must be a full http(s) address.'));
    }

    if (!(await saveField(rest.id, { orderingUrl: orderingUrl || null }, 'ordering site'))) {
      invalid("Couldn't save that link just now.");
    }
    return { saved: true as const };
  }
);

/**
 * `Reply-To` on every guest email. Clearing is allowed on purpose: an empty
 * contact email is a state `setupGaps` and the templates already handle.
 */
export const saveContactEmail = form(
  v.object({ slug: v.string(), contactEmail: v.pipe(text, v.toLowerCase()) }),
  async ({ slug, contactEmail }, issue) => {
    const rest = await ownerRestaurant(slug);

    if (contactEmail && !EMAIL_RE.test(contactEmail)) {
      invalid(issue.contactEmail('Please enter a valid email address.'));
    }

    if (!(await saveField(rest.id, { contactEmail: contactEmail || null }, 'contact email'))) {
      invalid("Couldn't save that address just now.");
    }
    return { saved: true as const, cleared: contactEmail === '' };
  }
);

/**
 * Only a key `GUEST_ACCENTS` knows is stored, never a posted colour: every ink
 * there is measured for AA on the guest cream. The house amber stores null.
 */
export const saveAccent = form(
  v.object({
    slug: v.string(),
    accent: v.picklist(
      GUEST_ACCENTS.map((a) => a.key),
      'Please choose one of the inks shown.'
    )
  }),
  async ({ slug, accent }) => {
    const rest = await ownerRestaurant(slug);

    const stored = accent === DEFAULT_GUEST_ACCENT ? null : accent;
    if (!(await saveField(rest.id, { accent: stored }, 'accent'))) {
      invalid("Couldn't save that just now.");
    }
    return { saved: true as const };
  }
);

/**
 * `replaceUpload`'s order: a failure part-way never leaves the row naming a
 * logo already gone. An empty file input posts nothing, so `logo` is optional
 * and `readLogoUpload` words its absence.
 */
export const uploadLogo = form(
  v.object({ slug: v.string(), logo: v.optional(v.file('Choose an image first.')) }),
  async ({ slug, logo }, issue) => {
    const rest = await ownerRestaurant(slug);
    const upload = readLogoUpload(logo ?? null);
    if (upload.status === 'none') invalid(issue.logo('Choose an image first.'));
    if (upload.status === 'invalid') invalid(issue.logo(upload.message));

    if (!uploadsConfigured()) invalid('Uploads are not configured.');

    const failed = await replaceUpload(
      upload,
      () => writeColumns(rest.id, { logoKey: upload.key }),
      rest.logoKey
    );
    if (failed === 'store') invalid("Couldn't upload that logo just now.");
    if (failed === 'point') invalid("Couldn't save that logo just now.");
    return { uploaded: true as const };
  }
);

/** A logo already gone is success: the owner asked for no logo, and there is none. */
export const removeLogo = form(v.object({ slug: v.string() }), async ({ slug }) => {
  const rest = await ownerRestaurant(slug);
  if (!rest.logoKey) return { removed: true as const };

  const removed = await removeUpload(rest.logoKey, () => writeColumns(rest.id, { logoKey: null }));
  if (!removed) invalid("Couldn't remove the logo just now.");
  return { removed: true as const };
});
