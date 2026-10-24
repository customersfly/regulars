import { invalid } from '@sveltejs/kit';
import { and, eq, isNotNull, type SQL } from 'drizzle-orm';
import * as v from 'valibot';
import { db } from '#lib/server/db/index.js';
import { restaurant } from '#lib/server/db/schema.js';
import { readLogoUpload, removeUpload, replaceUpload, uploadsBucket } from '#lib/server/uploads.js';
import { ownerForm } from '#lib/server/access.js';
import { EMAIL_RE, isHttpUrl, parseOrderingPhone, text } from '#lib/server/validation.js';
import { hasOrderingWay, redeemsOnline } from '#lib/redemption.js';
import { DEFAULT_GUEST_ACCENT, parseGuestAccent } from '#lib/guest-accent.js';
import { logError } from '#lib/server/log.js';

// The owner's own settings. Each form re-checks the membership the page's slug
// names: the hook leaves remote calls alone.

/** The columns this page writes: the owner's own, never a provisioning fact. */
type OwnerColumns = Partial<
  Pick<
    typeof restaurant.$inferInsert,
    'orderingUrl' | 'orderingPhone' | 'contactEmail' | 'accent' | 'logoKey'
  >
>;

const writeColumns = (id: string, values: OwnerColumns) =>
  db.update(restaurant).set(values).where(eq(restaurant.id, id));

/**
 * One field's save. `onlyIf` guards a write that takes a way to order away:
 * checked in the statement itself, since neon-http has no transactions, so
 * the link form and the phone form clearing at once cannot both land.
 */
async function saveField(
  id: string,
  values: OwnerColumns,
  what: string,
  onlyIf?: SQL
): Promise<'saved' | 'refused' | 'failed'> {
  try {
    const written = await db
      .update(restaurant)
      .set(values)
      .where(and(eq(restaurant.id, id), onlyIf))
      .returning({ id: restaurant.id });
    return written.length > 0 ? 'saved' : 'refused';
  } catch (e) {
    logError(`settings: saving ${what} failed`, e);
    return 'failed';
  }
}

const NEEDS_LINK =
  'Please enter the link to your online ordering site. To go without one, add a phone for orders first.';
const NEEDS_PHONE =
  'This number is the only way to order. Add your ordering site link before taking it off.';

/**
 * Validation matches the admin form: http(s) when present, and required when
 * the mode has an online door with no phone for orders behind it. With a
 * phone, the link may go: the call door then stands alone.
 */
export const saveOrderingUrl = ownerForm(
  v.object({ orderingUrl: text }),
  async (rest, { orderingUrl }, issue) => {
    if (!hasOrderingWay({ ...rest, orderingUrl })) invalid(issue.orderingUrl(NEEDS_LINK));
    if (orderingUrl && !isHttpUrl(orderingUrl)) {
      invalid(issue.orderingUrl('The ordering site link must be a full http(s) address.'));
    }

    // Clearing the link leans on the phone, which must still be there when the write lands.
    const clearing = !orderingUrl && redeemsOnline(rest.redemption);
    const outcome = await saveField(
      rest.id,
      { orderingUrl: orderingUrl || null },
      'ordering site',
      clearing ? isNotNull(restaurant.orderingPhone) : undefined
    );
    if (outcome === 'refused') invalid(issue.orderingUrl(NEEDS_LINK));
    if (outcome === 'failed') invalid("Couldn't save that link just now.");
    return { saved: true as const };
  }
);

/**
 * The call door's number, stored as E.164. Clearing it takes the door off
 * every link, unless it is the only way to order: then the ordering site goes
 * in first. Its own form, not a field of the ordering-site form, so a save of
 * one never clears the other.
 */
export const saveOrderingPhone = ownerForm(
  v.object({ orderingPhone: text }),
  async (rest, { orderingPhone }, issue) => {
    const phone = parseOrderingPhone(orderingPhone);
    if (phone.message) invalid(issue.orderingPhone(phone.message));
    if (!hasOrderingWay({ ...rest, orderingPhone: phone.phone })) {
      invalid(issue.orderingPhone(NEEDS_PHONE));
    }

    const clearing = !phone.phone && redeemsOnline(rest.redemption);
    const outcome = await saveField(
      rest.id,
      { orderingPhone: phone.phone },
      'ordering phone',
      clearing ? isNotNull(restaurant.orderingUrl) : undefined
    );
    if (outcome === 'refused') invalid(issue.orderingPhone(NEEDS_PHONE));
    if (outcome === 'failed') invalid("Couldn't save that number just now.");
    return { cleared: phone.phone === null };
  }
);

/**
 * `Reply-To` on every guest email. Clearing is allowed on purpose: an empty
 * contact email is a state `setupGaps` and the templates already handle.
 */
export const saveContactEmail = ownerForm(
  v.object({ contactEmail: text }),
  async (rest, { contactEmail }, issue) => {
    const address = contactEmail.toLowerCase();

    if (address && !EMAIL_RE.test(address)) {
      invalid(issue.contactEmail('Please enter a valid email address.'));
    }

    if (
      (await saveField(rest.id, { contactEmail: address || null }, 'contact email')) !== 'saved'
    ) {
      invalid("Couldn't save that address just now.");
    }
    // The address comes back with the result: the page's data is a refresh behind it.
    return { address };
  }
);

/**
 * Only a key `GUEST_ACCENTS` knows is stored, never a posted colour: every ink
 * there is measured for AA on the guest cream. The house amber stores null.
 */
export const saveAccent = ownerForm(v.object({ accent: text }), async (rest, data, issue) => {
  const accent = parseGuestAccent(data.accent);
  if (!accent) invalid(issue.accent('Please choose one of the inks shown.'));

  const stored = accent === DEFAULT_GUEST_ACCENT ? null : accent;
  if ((await saveField(rest.id, { accent: stored }, 'accent')) !== 'saved') {
    invalid("Couldn't save that just now.");
  }
  return { saved: true as const };
});

/**
 * One form for the logo, told apart by which button sent it, so the card has
 * one outcome. An upload keeps `replaceUpload`'s order: a failure part-way
 * never leaves the row naming a logo already gone. A logo already gone is the
 * outcome a removal asked for.
 */
export const saveLogo = ownerForm(
  v.object({ action: v.picklist(['upload', 'remove']), logo: v.optional(v.file()) }),
  async (rest, { action, logo }, issue) => {
    const point = (logoKey: string | null) => writeColumns(rest.id, { logoKey });

    if (action === 'remove') {
      if (rest.logoKey && !(await removeUpload(rest.logoKey, () => point(null)))) {
        invalid("Couldn't remove the logo just now.");
      }
      return { removed: true as const };
    }

    const upload = readLogoUpload(logo ?? null);
    if (upload.status === 'none') invalid(issue.logo('Choose an image first.'));
    if (upload.status === 'invalid') invalid(issue.logo(upload.message));
    if (!uploadsBucket()) invalid('Uploads are not configured.');

    const failed = await replaceUpload(upload, () => point(upload.key), rest.logoKey);
    if (failed === 'store') invalid("Couldn't upload that logo just now.");
    if (failed === 'point') invalid("Couldn't save that logo just now.");
    return { uploaded: true as const };
  }
);
