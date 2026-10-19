import { restaurantOf } from '#lib/server/access.js';
import { findAutomation } from '#lib/server/automations.js';
import { countsFor, partnerSignupUrl, requirePartner, sourceCounts } from '#lib/server/partners.js';
import { cardPrompt, qrSvg } from '#lib/server/qr.js';
import { CARD_ACCEPT_ATTR } from '#lib/server/uploads.js';
import type { PageServerLoad } from './$types';

/**
 * One partner code: its QR, its figures and its window card, made like the
 * table card. Its card's writes are the remote forms in `../../qr.remote.ts`.
 */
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
