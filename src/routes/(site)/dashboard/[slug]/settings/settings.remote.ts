import { invalid } from '@sveltejs/kit';
import { EMAIL_FROM } from '$app/env/private';
import { form, query } from '$app/server';
import * as v from 'valibot';
import { formatPhone } from '#lib/format.js';
import { DEFAULT_GUEST_ACCENT, parseGuestAccent } from '#lib/guest-accent.js';
import { requireRestaurant } from '#lib/server/guards.js';
import {
  removeLogo,
  saveAccent,
  saveLogo as storeLogo,
  saveOwnerDetails,
  type StoredDetails,
} from '#lib/server/owner-settings.js';
import { refuse } from '#lib/server/refuse.js';

const text = v.optional(v.string(), '');
// The restaurant's slug, posted by `.for(slug)` and checked by the guard.
const id = v.pipe(v.string(), v.minLength(1));

/** The ordering link, phone and reply-to as the fields show them. */
const shown = (r: StoredDetails) => ({
  orderingUrl: r.orderingUrl ?? '',
  // As a person reads it; the save parses it back to E.164.
  orderingPhone: r.orderingPhone ? formatPhone(r.orderingPhone) : '',
  contactEmail: r.contactEmail ?? '',
});

/** What the owner edits, as the fields show it. */
export const getSettings = query(id, async (slug) => {
  const r = await requireRestaurant(slug);
  return {
    redemption: r.redemption,
    ...shown(r),
    accent: parseGuestAccent(r.accent) ?? DEFAULT_GUEST_ACCENT,
    // The From address on every guest email. Not a secret.
    sendingAddress: EMAIL_FROM,
  };
});

/** The ordering link, the phone for orders and the reply-to address, saved together. */
export const saveDetails = form(
  v.object({ id, orderingUrl: text, orderingPhone: text, contactEmail: text }),
  async ({ id: slug, ...input }, issue) => {
    const r = await requireRestaurant(slug);
    const outcome = await saveOwnerDetails(r, input);
    if ('problems' in outcome) refuse(issue, outcome.problems);
    // What was stored, so the page reseeds its fields without waiting for the refreshed query.
    return shown(outcome.stored);
  },
);

/** One of the measured inks, never a posted colour. */
export const saveInk = form(v.object({ id, accent: text }), async ({ id: slug, accent }, issue) => {
  const r = await requireRestaurant(slug);
  if (!(await saveAccent(r.id, accent))) invalid(issue.accent('Choose one of the inks shown.'));
  return { saved: true };
});

/** Upload and removal in one form, told apart by the button that sent it. */
export const saveLogo = form(
  v.object({ id, action: v.picklist(['upload', 'remove']), logo: v.optional(v.file()) }),
  async ({ id: slug, action, logo }, issue) => {
    const r = await requireRestaurant(slug);
    if (action === 'remove') {
      if (!(await removeLogo(r))) invalid('The logo could not be removed just now. Try again.');
      return { removed: true };
    }
    const outcome = await storeLogo(r, logo);
    if ('problem' in outcome) invalid(issue.logo(outcome.problem));
    return { removed: false };
  },
);
