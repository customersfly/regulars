import type { R2Bucket } from '@cloudflare/workers-types';

/**
 * The printable QR PDF: a table card designed outside the app and uploaded
 * here, since no PDF library runs on workerd. The app's part is a prompt plus
 * storage in UPLOADS. Only the download is shared with the owner; every write
 * here is admin-only. See docs/decisions.md, "The table-card PDF is designed
 * outside the app".
 */

const MAX_BYTES = 10 * 1024 * 1024;

export const QR_PDF_ACCEPT_ATTR = 'application/pdf,.pdf';

export type QrPdfUpload =
  | { status: 'none' }
  | { status: 'invalid'; message: string }
  | { status: 'ok'; key: string; body: ArrayBuffer };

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
  return { status: 'ok', key: `qr-pdf-${crypto.randomUUID()}.pdf`, body };
}

/** Stores the object. Content type is our constant, never the client's. */
export async function putQrPdf(bucket: R2Bucket, upload: Extract<QrPdfUpload, { status: 'ok' }>) {
  await bucket.put(upload.key, upload.body, {
    httpMetadata: { contentType: 'application/pdf' }
  });
}

/**
 * Best-effort removal of a replaced PDF. Never throws: an orphaned object is
 * cheaper than failing a save that has otherwise succeeded.
 */
export async function deleteQrPdf(bucket: R2Bucket, key: string | null | undefined) {
  if (!key) return;
  try {
    await bucket.delete(key);
  } catch (e) {
    console.error(`qr-pdf: could not delete ${key}: ${e instanceof Error ? e.message : e}`);
  }
}

/**
 * The prompt an admin hands to an AI agent, with the QR SVG, to get the card
 * designed. Deliberately short and leaves colour to the agent: prescribing the
 * palette got back bland cards. The offer is required, never invented. The
 * prompt makes the agent supply the quiet zone, since `qrSvg` leans on the
 * white backing its callers give it.
 */
export function qrPdfPrompt(opts: {
  restaurantName: string;
  signupUrl: string;
  offerDescription: string;
  address: string | null;
  /** The partner business whose window this card hangs in, for a partner code's card. */
  partner?: { name: string } | null;
}): string {
  // Lowercased the way the VIP page renders it mid-sentence.
  const offer = opts.offerDescription.toLowerCase();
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
