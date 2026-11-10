import { getRequestEvent } from '$app/server';
import { adminForm } from '#lib/server/access.js';
import { requirePartner } from '#lib/server/partners.js';
import { cardPdf, partnerCard, removeCard, uploadCard } from '#lib/server/uploads.js';

/** The page's partner, or the 404 its page gives. */
const pagePartner = (restaurantId: string) =>
  requirePartner(restaurantId, getRequestEvent().params.key ?? '');

/** The same forms as the table card's in `../../qr.remote.ts`: one `CardRecipe` takes both. */
export const uploadPdf = adminForm(cardPdf, async (rest, { pdf }, issue) => {
  const partner = await pagePartner(rest.id);
  return uploadCard(pdf, issue, partner.qrPdfKey, partnerCard(partner.id));
});

export const removePdf = adminForm(async (rest) => {
  const partner = await pagePartner(rest.id);
  return removeCard(partner.qrPdfKey, partnerCard(partner.id));
});
