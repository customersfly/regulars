import { restaurantOf } from '#lib/server/access.js';
import { findAutomation } from '#lib/server/automations.js';
import { countsFor, listPartners, partnerSignupUrl, sourceCounts } from '#lib/server/partners.js';
import { REFERRAL_SOURCE_ID } from '#lib/server/referrals.js';
import { cardPrompt, qrSvg } from '#lib/server/qr.js';
import { CARD_ACCEPT_ATTR } from '#lib/server/uploads.js';
import { signupUrl } from '#lib/guest-links.js';
import type { PageServerLoad } from './$types';

/** The page's writes are the remote forms in `qr.remote.ts`. */
export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event);
  const [welcome, partners] = await Promise.all([
    findAutomation(rest.id, 'welcome'),
    listPartners(rest.id)
  ]);
  const counts = await sourceCounts(rest.id, welcome?.campaignId, rest.redemption);
  const referred = countsFor(counts, REFERRAL_SOURCE_ID);
  const ownUrl = signupUrl(event.url.origin, rest.slug);

  return {
    signupUrl: ownUrl,
    qrSvg: qrSvg(ownUrl),
    prompt: cardPrompt({
      restaurantName: rest.name,
      signupUrl: ownUrl,
      offerDescription: welcome?.offers[0].description,
      address: rest.address
    }),
    pdfAccept: CARD_ACCEPT_ATTR,
    pdf: { uploaded: rest.qrPdfKey !== null, uploadedAt: rest.qrPdfUploadedAt },
    partners: partners.map((p) => {
      const url = partnerSignupUrl(event.url.origin, rest.slug, p.key);
      return {
        key: p.key,
        name: p.name,
        retired: p.retiredAt !== null,
        url,
        qrSvg: qrSvg(url),
        hasCard: p.qrPdfKey !== null,
        ...countsFor(counts, p.id)
      };
    }),
    /** Guests who joined with no partner and no friend's link: the restaurant's own tables. */
    direct: countsFor(counts, null),
    /** Guests who joined through another guest's referral link; null until there is one. */
    referred: referred.signups > 0 ? referred : null
  };
};
