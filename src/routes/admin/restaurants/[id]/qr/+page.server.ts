import { error, fail } from '@sveltejs/kit';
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
import {
  QR_PDF_ACCEPT_ATTR,
  deleteQrPdf,
  putQrPdf,
  qrPdfPrompt,
  readQrPdfUpload
} from '$lib/server/qr-pdf';
import { partnerKeyProblem } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

// The signup QR page: the code and its downloads, the PDF prompt and upload
// slot, and the restaurant's partner codes. The /admin guard in hooks is the
// whole authorization.

// The columns this page alone needs beyond `restaurantFromParams`.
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
  const [own, welcome, partners] = await Promise.all([
    ownColumns(rest.id),
    findAutomation(rest.id, 'welcome'),
    listPartners(rest.id)
  ]);

  // The request origin, never SITE_URL.
  const signupUrl = `${event.url.origin}/${rest.slug}/vip`;

  // No welcome offer, no prompt: a card printed then would advertise a gift nobody can claim.
  const offerDescription = welcome?.description.trim();

  const counts = partners.length
    ? await sourceCounts(rest.id, welcome?.campaignId, rest.redemption)
    : new Map();
  const referred = countsFor(counts, REFERRAL_SOURCE_ID);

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
    pdf: { uploaded: own.qrPdfKey !== null, uploadedAt: own.qrPdfUploadedAt },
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
    /** Guests who joined with no partner and no friend's link — the restaurant's own tables. */
    direct: countsFor(counts, null),
    /** Guests who joined through another guest's referral link; null until there is one. */
    referred: referred.signups > 0 ? referred : null
  };
};

const NAME_MAX = 80;

async function retire(event: Parameters<Actions[string]>[0], retired: boolean) {
  const rest = await restaurantFromParams(event);
  const key = String((await event.request.formData()).get('key') ?? '');
  const found = await setPartnerRetired(rest.id, key, retired);
  if (!found) return fail(404, { partnerMessage: 'There is no partner code with that name.' });
  return retired ? { partnerRetired: found.name } : { partnerRestored: found.name };
}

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
      // Best-effort clean-up of the orphaned object, never a second error.
      await deleteQrPdf(bucket, upload.key);
      return fail(500, { pdfMessage: "Couldn't save that PDF just now." });
    }

    // Only once the row points at the new object.
    await deleteQrPdf(bucket, old.qrPdfKey);

    return { pdfSaved: true as const };
  },

  removePdf: async (event) => {
    const rest = await restaurantFromParams(event);
    const old = await ownColumns(rest.id);
    if (!old.qrPdfKey) return { pdfRemoved: true as const };

    // Clear the reference first: an orphaned object is cheaper than a row pointing at a deleted one.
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
  },

  /** The key is printed on the code, so there is deliberately no rename action. */
  addPartner: async (event) => {
    const rest = await restaurantFromParams(event);
    const form = await event.request.formData();
    const name = String(form.get('name') ?? '').trim();
    const key = normalizePartnerKey(String(form.get('key') ?? ''));
    const values = { name, key };

    if (!name) return fail(400, { partnerMessage: 'Give the partner a name.', values });
    if (name.length > NAME_MAX) {
      return fail(400, { partnerMessage: 'That name is too long.', values });
    }
    const problem = partnerKeyProblem(key);
    if (problem) return fail(400, { partnerMessage: problem, values });

    const result = await createPartner(rest.id, values);
    if (!result.ok) {
      return fail(409, {
        partnerMessage: 'This restaurant already has a partner code by that name. Pick another.',
        values
      });
    }
    return { partnerAdded: result.partner.name };
  },

  /** Retired, never deleted: the code in the window still credits the partner. */
  retirePartner: (event) => retire(event, true),
  restorePartner: (event) => retire(event, false)
};
