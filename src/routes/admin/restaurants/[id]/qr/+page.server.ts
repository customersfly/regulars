import { error, fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { restaurantFromParams } from '$lib/server/admin-routes';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { findWelcomeCampaign } from '$lib/server/offers';
import { qrSvg } from '$lib/server/qr';
import {
  QR_PDF_ACCEPT_ATTR,
  deleteQrPdf,
  putQrPdf,
  qrPdfPrompt,
  readQrPdfUpload
} from '$lib/server/qr-pdf';
import type { Actions, PageServerLoad } from './$types';

/**
 * The signup QR page: the code itself with its downloads, the prompt an AI
 * agent turns into a printable half-Letter PDF, and the upload slot for the
 * result. The /admin guard in hooks is the whole authorization story.
 */

// The columns this page needs beyond `restaurantFromParams` — deliberately
// not widened onto it, since every field there carries a reason shared by all
// subpages: the PDF pair is this page's alone, and `address` is only here so
// the prompt can put it on the printed card.
async function ownColumns(id: string) {
  const [row] = await db
    .select({
      qrPdfKey: restaurant.qrPdfKey,
      qrPdfUploadedAt: restaurant.qrPdfUploadedAt,
      address: restaurant.address
    })
    .from(restaurant)
    .where(eq(restaurant.id, id))
    .limit(1);
  if (!row) error(404, 'That restaurant no longer exists.');
  return row;
}

export const load: PageServerLoad = async (event) => {
  const rest = await restaurantFromParams(event);
  const [own, welcome] = await Promise.all([ownColumns(rest.id), findWelcomeCampaign(rest.id)]);

  // The request origin, like every link the app hands out — never SITE_URL.
  const signupUrl = `${event.url.origin}/${rest.slug}/vip`;

  // No welcome offer, no prompt: the signup page 500s in that state
  // (`requireWelcome`), so a card printed from invented copy would advertise a
  // gift that is neither configured nor claimable. The page says why instead.
  const offerDescription = welcome?.description.trim();

  return {
    restaurant: rest,
    signupUrl,
    qrSvg: qrSvg(signupUrl),
    prompt: offerDescription
      ? qrPdfPrompt({
          restaurantName: rest.name,
          signupUrl,
          offerDescription,
          address: own.address
        })
      : null,
    pdfAccept: QR_PDF_ACCEPT_ATTR,
    pdf: { uploaded: own.qrPdfKey !== null, uploadedAt: own.qrPdfUploadedAt }
  };
};

export const actions: Actions = {
  uploadPdf: async (event) => {
    const rest = await restaurantFromParams(event);
    const old = await ownColumns(rest.id);

    const upload = await readQrPdfUpload((await event.request.formData()).get('pdf'));
    if (upload.status === 'none') return fail(400, { pdfMessage: 'Choose a PDF file first.' });
    if (upload.status === 'invalid') return fail(400, { pdfMessage: upload.message });

    const bucket = event.platform?.env.UPLOADS;
    if (!bucket) return fail(500, { pdfMessage: 'Uploads are not configured.' });

    try {
      await putQrPdf(bucket, upload);
    } catch (e) {
      console.error(`admin: uploading QR PDF failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { pdfMessage: "Couldn't upload that PDF." });
    }

    try {
      await db
        .update(restaurant)
        .set({ qrPdfKey: upload.key, qrPdfUploadedAt: new Date() })
        .where(eq(restaurant.id, rest.id));
    } catch (e) {
      console.error(`admin: saving QR PDF failed: ${e instanceof Error ? e.message : e}`);
      // The new object would be orphaned; best-effort clean-up, never a
      // second error — same handling as the owner logo upload.
      await deleteQrPdf(bucket, upload.key);
      return fail(500, { pdfMessage: "Couldn't save that PDF just now." });
    }

    // Only once the row points at the new object, so a failure above can never
    // leave the restaurant referencing a PDF we already deleted.
    await deleteQrPdf(bucket, old.qrPdfKey);

    return { pdfSaved: true as const };
  },

  removePdf: async (event) => {
    const rest = await restaurantFromParams(event);
    const old = await ownColumns(rest.id);
    // Already gone is the outcome asked for, not a failure.
    if (!old.qrPdfKey) return { pdfRemoved: true as const };

    // Clear the reference first: an orphaned object is cheaper than a row
    // pointing at a deleted one.
    try {
      await db
        .update(restaurant)
        .set({ qrPdfKey: null, qrPdfUploadedAt: null })
        .where(eq(restaurant.id, rest.id));
    } catch (e) {
      console.error(`admin: removing QR PDF failed: ${e instanceof Error ? e.message : e}`);
      return fail(500, { pdfMessage: "Couldn't remove the PDF just now." });
    }

    const bucket = event.platform?.env.UPLOADS;
    if (bucket) await deleteQrPdf(bucket, old.qrPdfKey);

    return { pdfRemoved: true as const };
  }
};
