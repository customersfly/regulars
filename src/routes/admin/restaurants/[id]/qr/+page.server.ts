import { fail } from '@sveltejs/kit';
import { restaurantOf } from '$lib/server/access';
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
import { cardPrompt, qrSvg } from '$lib/server/qr';
import { CARD_ACCEPT_ATTR, removeCard, restaurantCard, uploadCard } from '$lib/server/uploads';
import { formText, partnerKeyProblem } from '$lib/server/validation';
import { signupUrl } from '$lib/guest-links';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = async (event) => {
  void event.params.id; // see the layout's load
  const rest = restaurantOf(event.locals);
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
      offerDescription: welcome?.description,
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

const NAME_MAX = 80;

async function retire(event: RequestEvent, retired: boolean) {
  const rest = restaurantOf(event.locals);
  const key = formText(await event.request.formData(), 'key');
  const found = await setPartnerRetired(rest.id, key, retired);
  if (!found) return fail(404, { partnerMessage: 'There is no partner code with that name.' });
  return retired ? { partnerRetired: found.name } : { partnerRestored: found.name };
}

export const actions: Actions = {
  uploadPdf: async (event) => {
    const rest = restaurantOf(event.locals);
    return uploadCard(event, rest.qrPdfKey, restaurantCard(rest.id));
  },

  removePdf: async (event) => {
    const rest = restaurantOf(event.locals);
    return removeCard(event, rest.qrPdfKey, restaurantCard(rest.id));
  },

  /** The key is printed on the code, so there is deliberately no rename action. */
  addPartner: async (event) => {
    const rest = restaurantOf(event.locals);
    const form = await event.request.formData();
    const name = formText(form, 'name');
    const key = normalizePartnerKey(formText(form, 'key'));

    if (!name) return fail(400, { partnerMessage: 'Give the partner a name.' });
    if (name.length > NAME_MAX) return fail(400, { partnerMessage: 'That name is too long.' });
    const problem = partnerKeyProblem(key);
    if (problem) return fail(400, { partnerMessage: problem });

    const created = await createPartner(rest.id, { name, key });
    if (!created) {
      return fail(409, {
        partnerMessage: 'This restaurant already has a partner code by that name. Pick another.'
      });
    }
    return { partnerAdded: created.name };
  },

  /** Retired, never deleted: the code in the window still credits the partner. */
  retirePartner: (event) => retire(event, true),
  restorePartner: (event) => retire(event, false)
};
