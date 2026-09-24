import { error, fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { restaurantFromParams } from '$lib/server/admin-routes';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { findAutomation } from '$lib/server/automations';
import {
  countsFor,
  findPartner,
  partnerSignupUrl,
  setPartnerPdf,
  sourceCounts
} from '$lib/server/partners';
import { qrSvg } from '$lib/server/qr';
import {
  QR_PDF_ACCEPT_ATTR,
  deleteQrPdf,
  putQrPdf,
  qrPdfPrompt,
  readQrPdfUpload
} from '$lib/server/qr-pdf';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/**
 * One partner code: its QR, its figures, and the same four-step card recipe the
 * restaurant's own card uses, with the prompt told the card
 * hangs in this partner's window.
 *
 * The upload keeps the restaurant card's discipline exactly — store the new
 * object, point the row at it, only then delete the old one — so a failure at
 * any step leaves the partner pointing at a file that exists.
 */

async function partnerFromParams(event: RequestEvent) {
  const rest = await restaurantFromParams(event);
  const found = await findPartner(rest.id, event.params.key);
  if (!found) error(404, 'There is no partner code with that name.');
  return { rest, partner: found };
}

export const load: PageServerLoad = async (event) => {
  const { rest, partner } = await partnerFromParams(event);
  const [welcome, [own]] = await Promise.all([
    findAutomation(rest.id, 'welcome'),
    db
      .select({ address: restaurant.address })
      .from(restaurant)
      .where(eq(restaurant.id, rest.id))
      .limit(1)
  ]);
  const counts = await sourceCounts(rest.id, welcome?.campaignId, rest.redemption);

  const signupUrl = partnerSignupUrl(event.url.origin, rest.slug, partner.key);
  const offerDescription = welcome?.description.trim();

  return {
    restaurant: rest,
    partner: {
      name: partner.name,
      key: partner.key,
      retired: partner.retiredAt !== null,
      ...countsFor(counts, partner.id)
    },
    signupUrl,
    qrSvg: qrSvg(signupUrl),
    // No welcome offer, no prompt — the same rule and reason as the
    // restaurant's own card.
    prompt: offerDescription
      ? qrPdfPrompt({
          restaurantName: rest.name,
          signupUrl,
          offerDescription,
          address: own?.address ?? null,
          partner: { name: partner.name }
        })
      : null,
    pdfAccept: QR_PDF_ACCEPT_ATTR,
    pdf: { uploaded: partner.qrPdfKey !== null, uploadedAt: partner.qrPdfUploadedAt }
  };
};

export const actions: Actions = {
  uploadPdf: async (event) => {
    const { partner } = await partnerFromParams(event);

    const upload = await readQrPdfUpload((await event.request.formData()).get('pdf'));
    if (upload.status === 'none') return fail(400, { pdfMessage: 'Choose a PDF file first.' });
    if (upload.status === 'invalid') return fail(400, { pdfMessage: upload.message });

    const bucket = event.platform?.env.UPLOADS;
    if (!bucket) return fail(500, { pdfMessage: 'Uploads are not configured.' });

    try {
      await putQrPdf(bucket, upload);
    } catch (e) {
      console.error(`admin: uploading partner PDF failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { pdfMessage: "Couldn't upload that PDF." });
    }

    try {
      await setPartnerPdf(partner.id, upload.key);
    } catch (e) {
      console.error(`admin: saving partner PDF failed: ${e instanceof Error ? e.message : e}`);
      await deleteQrPdf(bucket, upload.key);
      return fail(500, { pdfMessage: "Couldn't save that PDF just now." });
    }

    await deleteQrPdf(bucket, partner.qrPdfKey);
    return { pdfSaved: true as const };
  },

  removePdf: async (event) => {
    const { partner } = await partnerFromParams(event);
    if (!partner.qrPdfKey) return { pdfRemoved: true as const };

    try {
      await setPartnerPdf(partner.id, null);
    } catch (e) {
      console.error(`admin: removing partner PDF failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { pdfMessage: "Couldn't remove the PDF just now." });
    }

    const bucket = event.platform?.env.UPLOADS;
    if (bucket) await deleteQrPdf(bucket, partner.qrPdfKey);
    return { pdfRemoved: true as const };
  }
};
