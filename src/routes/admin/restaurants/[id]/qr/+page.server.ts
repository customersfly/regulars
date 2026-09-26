import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { restaurantFromParams } from '$lib/server/admin-routes';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { findAutomation } from '$lib/server/automations';
import {
  countsFor,
  createPartner,
  listPartners,
  normalizePartnerKey,
  partnerSignupUrl,
  setPartnerRetired,
  sourceCounts
} from '$lib/server/partners';
import { REFERRAL_SOURCE_ID } from '$lib/server/referrals';
import { qrSvg } from '$lib/server/qr';
import { QR_PDF_ACCEPT_ATTR, qrPdfPrompt, removeCardPdf, uploadCardPdf } from '$lib/server/qr-pdf';
import { partnerKeyProblem } from '$lib/server/validation';
import { signupUrl } from '$lib/guest-links';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

// The signup QR page: the code and its downloads, the PDF prompt and upload
// slot, and the restaurant's partner codes. The /admin guard in hooks is the
// whole authorization.

export const load: PageServerLoad = async (event) => {
  const rest = await restaurantFromParams(event);
  const [welcome, partners] = await Promise.all([
    findAutomation(rest.id, 'welcome'),
    listPartners(rest.id)
  ]);

  const url = signupUrl(event.url.origin, rest.slug);

  // No welcome offer, no prompt: a card printed then would advertise a gift nobody can claim.
  const offerDescription = welcome?.description.trim();

  const counts = partners.length
    ? await sourceCounts(rest.id, welcome?.campaignId, rest.redemption)
    : new Map();
  const referred = countsFor(counts, REFERRAL_SOURCE_ID);

  return {
    signupUrl: url,
    qrSvg: qrSvg(url),
    prompt: offerDescription
      ? qrPdfPrompt({
          restaurantName: rest.name,
          signupUrl: url,
          offerDescription,
          address: rest.address
        })
      : null,
    pdfAccept: QR_PDF_ACCEPT_ATTR,
    pdf: { uploaded: rest.qrPdfKey !== null, uploadedAt: rest.qrPdfUploadedAt },
    partners: partners.map((p) => {
      const url = partnerSignupUrl(event.url.origin, rest.slug, p.key);
      return {
        key: p.key,
        name: p.name,
        retired: p.retiredAt !== null,
        url,
        qrSvg: qrSvg(url),
        pdfReady: p.qrPdfKey !== null,
        ...countsFor(counts, p.id)
      };
    }),
    /** Guests who joined with no partner and no friend's link: the restaurant's own tables. */
    direct: countsFor(counts, null),
    /** Guests who joined through another guest's referral link; null until there is one. */
    referred: referred.signups > 0 ? referred : null
  };
};

const NAME_MAX = 80;

/** Points the restaurant's row at its card, or at none. */
const setCardKey = (id: string) => (key: string | null) =>
  db
    .update(restaurant)
    .set({ qrPdfKey: key, qrPdfUploadedAt: key ? new Date() : null })
    .where(eq(restaurant.id, id));

async function retire(event: RequestEvent, retired: boolean) {
  const rest = await restaurantFromParams(event);
  const key = String((await event.request.formData()).get('key') ?? '');
  const found = await setPartnerRetired(rest.id, key, retired);
  if (!found) return fail(404, { partnerMessage: 'There is no partner code with that name.' });
  return retired ? { partnerRetired: found.name } : { partnerRestored: found.name };
}

export const actions: Actions = {
  uploadPdf: async (event) => {
    const rest = await restaurantFromParams(event);
    return uploadCardPdf(event, rest.qrPdfKey, setCardKey(rest.id));
  },

  removePdf: async (event) => {
    const rest = await restaurantFromParams(event);
    return removeCardPdf(event, rest.qrPdfKey, setCardKey(rest.id));
  },

  /** The key is printed on the code, so there is deliberately no rename action. */
  addPartner: async (event) => {
    const rest = await restaurantFromParams(event);
    const form = await event.request.formData();
    const name = String(form.get('name') ?? '').trim();
    const key = normalizePartnerKey(String(form.get('key') ?? ''));

    // No echo of what was typed: the dialog keeps its own fields open on a refusal.
    if (!name) return fail(400, { partnerMessage: 'Give the partner a name.' });
    if (name.length > NAME_MAX) return fail(400, { partnerMessage: 'That name is too long.' });
    const problem = partnerKeyProblem(key);
    if (problem) return fail(400, { partnerMessage: problem });

    const result = await createPartner(rest.id, { name, key });
    if (!result.ok) {
      return fail(409, {
        partnerMessage: 'This restaurant already has a partner code by that name. Pick another.'
      });
    }
    return { partnerAdded: result.partner.name };
  },

  /** Retired, never deleted: the code in the window still credits the partner. */
  retirePartner: (event) => retire(event, true),
  restorePartner: (event) => retire(event, false)
};
