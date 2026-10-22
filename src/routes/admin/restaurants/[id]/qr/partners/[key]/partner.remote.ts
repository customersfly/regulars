import { form, getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { adminRestaurant } from '#lib/server/access.js';
import { requirePartner } from '#lib/server/partners.js';
import { partnerCard, removeCard, uploadCard } from '#lib/server/uploads.js';

/** The page's partner, or the 404 its page gives. */
const pagePartner = (restaurantId: string) =>
  requirePartner(restaurantId, getRequestEvent().params.key ?? '');

/** The same shape as the table card's forms in `../../qr.remote.ts`: one `CardRecipe` takes both. */
export const uploadPdf = form(v.object({ pdf: v.optional(v.file()) }), async ({ pdf }, issue) => {
  const rest = await adminRestaurant();
  const partner = await pagePartner(rest.id);
  return uploadCard(pdf, issue, partner.qrPdfKey, partnerCard(partner.id));
});

export const removePdf = form(async () => {
  const rest = await adminRestaurant();
  const partner = await pagePartner(rest.id);
  return removeCard(partner.qrPdfKey, partnerCard(partner.id));
});
