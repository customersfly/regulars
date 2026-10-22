import { invalid } from '@sveltejs/kit';
import { form } from '$app/server';
import * as v from 'valibot';
import { adminRestaurant } from '#lib/server/access.js';
import { createPartner, normalizePartnerKey, setPartnerRetired } from '#lib/server/partners.js';
import { removeCard, restaurantCard, uploadCard } from '#lib/server/uploads.js';
import { partnerKeyProblem } from '#lib/server/validation.js';

const text = v.pipe(v.optional(v.string(), ''), v.trim());

export const uploadPdf = form(v.object({ pdf: v.optional(v.file()) }), async ({ pdf }, issue) => {
  const rest = await adminRestaurant();
  return uploadCard(pdf, issue, rest.qrPdfKey, restaurantCard(rest.id));
});

export const removePdf = form(async () => {
  const rest = await adminRestaurant();
  return removeCard(rest.qrPdfKey, restaurantCard(rest.id));
});

const NAME_MAX = 80;

/** The key is printed on the code, so there is deliberately no rename form. */
export const addPartner = form(v.object({ name: text, key: text }), async (fields, issue) => {
  const rest = await adminRestaurant();
  const key = normalizePartnerKey(fields.key);

  if (!fields.name) invalid(issue.name('Give the partner a name.'));
  if (fields.name.length > NAME_MAX) invalid(issue.name('That name is too long.'));
  const problem = partnerKeyProblem(key);
  if (problem) invalid(issue.key(problem));

  const created = await createPartner(rest.id, { name: fields.name, key });
  if (!created) {
    invalid(issue.key('This restaurant already has a partner code by that name. Pick another.'));
  }
  return { added: created.name };
});

/** A partner row: `.for(partner.key)` posts the key as `id`. */
const partnerRow = v.object({ id: text });

async function retire(restaurantId: string, key: string, retired: boolean) {
  const found = await setPartnerRetired(restaurantId, key, retired);
  if (!found) invalid('There is no partner code with that name.');
  return { name: found.name, retired };
}

/** Retired, never deleted: the code in the window still credits the partner. */
export const retirePartner = form(partnerRow, async ({ id }) => {
  const rest = await adminRestaurant();
  return retire(rest.id, id, true);
});

export const restorePartner = form(partnerRow, async ({ id }) => {
  const rest = await adminRestaurant();
  return retire(rest.id, id, false);
});
