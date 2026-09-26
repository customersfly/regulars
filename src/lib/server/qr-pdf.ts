import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { partner, restaurant } from './db/schema';
import { removeUpload, replaceUpload, type Upload } from './uploads';

/**
 * The printable QR PDF: a table card designed outside the app and uploaded
 * here, since no PDF library runs on workerd. The app supplies the prompt and
 * storage. Only the download is shared with the owner; every write is admin-only.
 */

const MAX_BYTES = 10 * 1024 * 1024;

export const QR_PDF_ACCEPT_ATTR = 'application/pdf,.pdf';

export type QrPdfUpload =
  | { status: 'none' }
  | { status: 'invalid'; message: string }
  | ({ status: 'ok'; body: ArrayBuffer } & Upload);

const MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/**
 * Validates a PDF from a multipart form field. An empty file input submits a
 * File of size 0, which is "none", not an error. The magic bytes decide, never
 * the client's MIME type; the bytes read for the sniff are returned as `body`
 * so the store never reads the File twice.
 */
export async function readQrPdfUpload(value: FormDataEntryValue | null): Promise<QrPdfUpload> {
  if (!(value instanceof File) || value.size === 0) return { status: 'none' };
  if (value.size > MAX_BYTES) {
    return { status: 'invalid', message: 'The PDF must be 10 MB or smaller.' };
  }
  const body = await value.arrayBuffer();
  const head = new Uint8Array(body, 0, Math.min(MAGIC.length, body.byteLength));
  if (MAGIC.some((byte, i) => head[i] !== byte)) {
    return { status: 'invalid', message: "That file isn't a PDF." };
  }
  // Flat key: an R2 route param cannot contain a slash.
  return {
    status: 'ok',
    key: `qr-pdf-${crypto.randomUUID()}.pdf`,
    contentType: 'application/pdf',
    body
  };
}

/** Points a card's row at a stored PDF, or at none. */
type SetCardKey = (key: string | null) => Promise<unknown>;

const cardColumns = (key: string | null) => ({
  qrPdfKey: key,
  qrPdfUploadedAt: key ? new Date() : null
});

/** The restaurant's own table card, for the two actions below. */
export function restaurantCard(id: string): SetCardKey {
  return (key) => db.update(restaurant).set(cardColumns(key)).where(eq(restaurant.id, id));
}

/** A partner's window card, for the two actions below. */
export function partnerCard(id: string): SetCardKey {
  return (key) => db.update(partner).set(cardColumns(key)).where(eq(partner.id, id));
}

/**
 * The `uploadPdf` action the restaurant's card and every partner's share:
 * validate, then swap the stored card through `replaceUpload`.
 */
export async function uploadCardPdf(
  event: { request: Request; platform?: App.Platform },
  oldKey: string | null,
  setKey: SetCardKey
) {
  const upload = await readQrPdfUpload((await event.request.formData()).get('pdf'));
  if (upload.status === 'none') return fail(400, { pdfMessage: 'Choose a PDF file first.' });
  if (upload.status === 'invalid') return fail(400, { pdfMessage: upload.message });

  const bucket = event.platform?.env.UPLOADS;
  if (!bucket) return fail(500, { pdfMessage: 'Uploads are not configured.' });

  const failed = await replaceUpload(bucket, upload, () => setKey(upload.key), oldKey);
  if (failed === 'store') return fail(500, { pdfMessage: "Couldn't upload that PDF." });
  if (failed === 'point') return fail(500, { pdfMessage: "Couldn't save that PDF just now." });
  return { pdfSaved: true as const };
}

/** The shared `removePdf` action. A card already gone is the outcome asked for, not a failure. */
export async function removeCardPdf(
  event: { platform?: App.Platform },
  oldKey: string | null,
  setKey: SetCardKey
) {
  if (!oldKey) return { pdfRemoved: true as const };
  const removed = await removeUpload(event.platform?.env.UPLOADS, oldKey, () => setKey(null));
  if (!removed) return fail(500, { pdfMessage: "Couldn't remove the PDF just now." });
  return { pdfRemoved: true as const };
}

/**
 * The prompt an admin hands to an AI agent, with the QR SVG, to get the card
 * designed. Deliberately short and leaves colour to the agent: prescribing the
 * palette got back bland cards. The offer is required, never invented: with no
 * welcome offer there is no prompt, since a card printed then would advertise
 * a gift nobody can claim. The prompt makes the agent supply the quiet zone,
 * since `qrSvg` leans on the white backing its callers give it.
 */
export function qrPdfPrompt(opts: {
  restaurantName: string;
  signupUrl: string;
  offerDescription: string | undefined;
  address: string | null;
  /** The partner business whose window this card hangs in, for a partner code's card. */
  partner?: { name: string };
}): string | null {
  // Lowercased the way the VIP page renders it mid-sentence.
  const offer = opts.offerDescription?.trim().toLowerCase();
  if (!offer) return null;
  // No address, no line: nothing for the agent to improvise into.
  const address = opts.address ? `\n- Somewhere quiet, the address: ${opts.address}` : '';
  const piece = opts.partner ? 'window card' : 'table card';
  const setting = opts.partner
    ? `It hangs in the window of ${opts.partner.name}, a local business that partners with ${opts.restaurantName}. It has to be readable from the pavement and scannable from arm's length.`
    : "It lives on a restaurant table. It has to be readable across the room and scannable from arm's length.";
  return `Design a printed ${piece} for ${opts.restaurantName}: one print-ready PDF, exactly 5.5 × 8.5 inches, portrait, and nothing else.

Give it the energy of a great window poster from a local print shop: bold, warm, impossible to ignore, not a corporate flyer. Use few words, set big enough to read from a distance. No em dashes. Colour, type and layout are yours; just keep text as embedded vector fonts.

The QR code, the only untouchable part:
- Place the attached SVG as-is: never redrawn, recoloured or re-encoded, black on a white panel with clear white margin (at least four of its small squares wide), printed at 1.25 in or larger. It encodes exactly ${opts.signupUrl}

The card must get across:
- The offer, as the star: "${offer}"
- Scanning the code joins ${opts.restaurantName}'s VIP club and claims it.${address}
- Small print: "One per guest · Powered by CustomersFly".

${setting}`;
}
