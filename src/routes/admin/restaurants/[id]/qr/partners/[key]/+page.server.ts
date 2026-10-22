import { restaurantOf } from '#lib/server/access.js';
import { findAutomation } from '#lib/server/automations.js';
import { countsFor, partnerSignupUrl, requirePartner, sourceCounts } from '#lib/server/partners.js';
import { cardPrompt, qrSvg } from '#lib/server/qr.js';
import { CARD_ACCEPT_ATTR, partnerCard, removeCard, uploadCard } from '#lib/server/uploads.js';
import type { Actions, PageServerLoad } from './$types';

/** One partner code: its QR, its figures and its window card, made like the table card. */
export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event);
  const partner = await requirePartner(rest.id, event.params.key);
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
    prompt: cardPrompt({
      restaurantName: rest.name,
      signupUrl,
      offerDescription: welcome?.offers[0].description,
      address: rest.address,
      partner: { name: partner.name }
    }),
    pdfAccept: CARD_ACCEPT_ATTR,
    pdf: { uploaded: partner.qrPdfKey !== null, uploadedAt: partner.qrPdfUploadedAt }
  };
};

export const actions: Actions = {
  uploadPdf: async (event) => {
    const partner = await requirePartner(restaurantOf(event).id, event.params.key);
    return uploadCard(event.request, partner.qrPdfKey, partnerCard(partner.id));
  },

  removePdf: async (event) => {
    const partner = await requirePartner(restaurantOf(event).id, event.params.key);
    return removeCard(partner.qrPdfKey, partnerCard(partner.id));
  }
};
