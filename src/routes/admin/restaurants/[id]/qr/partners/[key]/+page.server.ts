import { partnerFromParams } from '$lib/server/admin-routes';
import { findAutomation } from '$lib/server/automations';
import { countsFor, partnerSignupUrl, sourceCounts } from '$lib/server/partners';
import { qrSvg } from '$lib/server/qr';
import {
  partnerCard,
  QR_PDF_ACCEPT_ATTR,
  qrPdfPrompt,
  removeCardPdf,
  uploadCardPdf
} from '$lib/server/qr-pdf';
import type { Actions, PageServerLoad } from './$types';

/**
 * One partner code: its QR, its figures, and the same four-step card recipe the
 * restaurant's own card uses, with the prompt told the card hangs in this
 * partner's window. Its card is stored and replaced exactly as the
 * restaurant's is.
 */

export const load: PageServerLoad = async (event) => {
  const { rest, partner } = await partnerFromParams(event);
  const welcome = await findAutomation(rest.id, 'welcome');
  const counts = await sourceCounts(rest.id, welcome?.campaignId, rest.redemption);

  const signupUrl = partnerSignupUrl(event.url.origin, rest.slug, partner.key);

  return {
    partner: {
      name: partner.name,
      key: partner.key,
      retired: partner.retiredAt !== null,
      ...countsFor(counts, partner.id)
    },
    signupUrl,
    qrSvg: qrSvg(signupUrl),
    prompt: qrPdfPrompt({
      restaurantName: rest.name,
      signupUrl,
      offerDescription: welcome?.description,
      address: rest.address,
      partner: { name: partner.name }
    }),
    pdfAccept: QR_PDF_ACCEPT_ATTR,
    pdf: { uploaded: partner.qrPdfKey !== null, uploadedAt: partner.qrPdfUploadedAt }
  };
};

export const actions: Actions = {
  uploadPdf: async (event) => {
    const { partner } = await partnerFromParams(event);
    return uploadCardPdf(event, partner.qrPdfKey, partnerCard(partner.id));
  },

  removePdf: async (event) => {
    const { partner } = await partnerFromParams(event);
    return removeCardPdf(event, partner.qrPdfKey, partnerCard(partner.id));
  }
};
