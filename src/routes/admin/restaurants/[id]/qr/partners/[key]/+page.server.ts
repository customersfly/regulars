import { restaurantOf } from '$lib/server/access';
import { findAutomation } from '$lib/server/automations';
import { countsFor, partnerSignupUrl, requirePartner, sourceCounts } from '$lib/server/partners';
import { cardPrompt, qrSvg } from '$lib/server/qr';
import { CARD_ACCEPT_ATTR, partnerCard, removeCard, uploadCard } from '$lib/server/uploads';
import type { Actions, PageServerLoad } from './$types';

/** One partner code: its QR, its figures and its window card, made like the table card. */
export const load: PageServerLoad = async (event) => {
  void event.params.id; // see the layout's load
  const rest = restaurantOf(event.locals);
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
      offerDescription: welcome?.description,
      address: rest.address,
      partner: { name: partner.name }
    }),
    pdfAccept: CARD_ACCEPT_ATTR,
    pdf: { uploaded: partner.qrPdfKey !== null, uploadedAt: partner.qrPdfUploadedAt }
  };
};

export const actions: Actions = {
  uploadPdf: async (event) => {
    const partner = await requirePartner(restaurantOf(event.locals).id, event.params.key);
    return uploadCard(event, partner.qrPdfKey, partnerCard(partner.id));
  },

  removePdf: async (event) => {
    const partner = await requirePartner(restaurantOf(event.locals).id, event.params.key);
    return removeCard(event, partner.qrPdfKey, partnerCard(partner.id));
  }
};
