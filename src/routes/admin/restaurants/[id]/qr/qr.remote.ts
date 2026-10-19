import * as v from 'valibot';
import { invalid } from '@sveltejs/kit';
import { form } from '$app/server';
import { adminRestaurant } from '#lib/server/access.js';
import {
  createPartner,
  normalizePartnerKey,
  requirePartner,
  setPartnerRetired
} from '#lib/server/partners.js';
import { partnerCard, removeCard, restaurantCard, uploadCard } from '#lib/server/uploads.js';
import { partnerKeyProblem } from '#lib/server/validation.js';

/**
 * The QR page's writes: the table card, each partner's window card, and the
 * partner codes. Every form carries the restaurant's id as a hidden field and
 * re-authorizes it through `adminRestaurant`; a partner's forms carry its key
 * too, looked up inside that restaurant only.
 */

const restaurantId = v.object({ id: v.string() });
const partnerKey = v.object({ id: v.string(), key: v.string() });
// An empty file input posts nothing, so `pdf` is optional and `uploadCard` words its absence.
const pdf = v.optional(v.file('Choose a PDF file first.'));

export const uploadTableCard = form(v.object({ id: v.string(), pdf }), async ({ id, pdf }) => {
  const rest = await adminRestaurant(id);
  return uploadCard(pdf, rest.qrPdfKey, restaurantCard(rest.id));
});

export const removeTableCard = form(restaurantId, async ({ id }) => {
  const rest = await adminRestaurant(id);
  return removeCard(rest.qrPdfKey, restaurantCard(rest.id));
});

/** A key that names no partner of this restaurant is the partner page's own 404. */
export const uploadPartnerCard = form(
  v.object({ id: v.string(), key: v.string(), pdf }),
  async ({ id, key, pdf }) => {
    const found = await requirePartner((await adminRestaurant(id)).id, key);
    return uploadCard(pdf, found.qrPdfKey, partnerCard(found.id));
  }
);

export const removePartnerCard = form(partnerKey, async ({ id, key }) => {
  const found = await requirePartner((await adminRestaurant(id)).id, key);
  return removeCard(found.qrPdfKey, partnerCard(found.id));
});

const NAME_MAX = 80;

/** The key is printed on the code, so there is deliberately no rename. */
export const addPartner = form(
  v.object({
    id: v.string(),
    name: v.pipe(
      v.string(),
      v.trim(),
      v.nonEmpty('Give the partner a name.'),
      v.maxLength(NAME_MAX, 'That name is too long.')
    ),
    key: v.pipe(v.string(), v.transform(normalizePartnerKey))
  }),
  async ({ id, name, key }, issue) => {
    const rest = await adminRestaurant(id);
    const problem = partnerKeyProblem(key);
    if (problem) invalid(issue.key(problem));

    const created = await createPartner(rest.id, { name, key });
    if (!created) {
      invalid(issue.key('This restaurant already has a partner code by that name. Pick another.'));
    }
    return { partnerAdded: created.name };
  }
);

/** Retired, never deleted: the code in the window still credits the partner. */
export const retireOrRestorePartner = form(
  v.object({ id: v.string(), key: v.string(), change: v.picklist(['retire', 'restore']) }),
  async ({ id, key, change }): Promise<{ partnerRetired?: string; partnerRestored?: string }> => {
    const rest = await adminRestaurant(id);
    const found = await setPartnerRetired(rest.id, key, change === 'retire');
    if (!found) invalid('There is no partner code with that name.');
    return change === 'retire' ? { partnerRetired: found.name } : { partnerRestored: found.name };
  }
);
