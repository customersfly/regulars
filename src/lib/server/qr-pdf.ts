import type { R2Bucket } from '@cloudflare/workers-types';

/**
 * The printable QR PDF — a half-Letter table card an admin has designed
 * *outside* the app and uploaded here. No PDF library runs on workerd (the
 * same constraint that shaped qr-png.ts, decisions.md §33), so the app's part
 * is a prompt for whatever AI agent the admin uses, plus storage for the
 * result. Stored in the UPLOADS bucket like the logos, under a random flat
 * key, and served through two download endpoints — the admin's
 * (`/admin/restaurants/[id]/qr/pdf`) and the owner's
 * (`/dashboard/[slug]/qr/pdf`), each gated its own way. Only the *download* is
 * shared: everything in this module that writes is admin-only.
 */

// A print PDF embeds fonts and possibly raster art, so it is allowed more room
// than a logo — but still bounded, so a bad upload can't sit in a Worker
// request for long.
const MAX_BYTES = 10 * 1024 * 1024;

export const QR_PDF_ACCEPT_ATTR = 'application/pdf,.pdf';

export type QrPdfUpload =
  | { status: 'none' }
  | { status: 'invalid'; message: string }
  | { status: 'ok'; key: string; body: ArrayBuffer };

// Every PDF opens with this, whatever produced it.
const MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/**
 * Validates a PDF file from a multipart form field. An empty file input still
 * submits a File with size 0, which is "they didn't choose one", not an error.
 *
 * The `%PDF-` magic bytes are what decides, not the client-supplied MIME type:
 * `file.type` must never be trusted, and some browsers submit `.pdf` files
 * with an empty type. Async because the sniff reads the bytes — which are then
 * returned as `body`, so the store never reads the File a second time (and the
 * DOM `File` / workers-types `Blob` mismatch logos.ts documents never comes up).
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
  // Flat key (an R2 route param cannot contain a slash), prefixed so a bucket
  // listing tells PDFs from logos at a glance.
  return { status: 'ok', key: `qr-pdf-${crypto.randomUUID()}.pdf`, body };
}

/** Stores the object. Content type is our constant, never the client's. */
export async function putQrPdf(bucket: R2Bucket, upload: Extract<QrPdfUpload, { status: 'ok' }>) {
  await bucket.put(upload.key, upload.body, {
    httpMetadata: { contentType: 'application/pdf' }
  });
}

/**
 * Best-effort removal of a replaced PDF. Never throws: the new file is already
 * stored and referenced, so failing here leaves an orphaned object, which is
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
 * The prompt an admin hands to an AI agent, together with the QR SVG from the
 * same page, to get the table card designed. Deliberately short: it pins the
 * deliverable, the QR rules and what the card must say, sets the mood with one
 * image (a window poster from a local print shop), and leaves everything else
 * — colour included — to the agent. A first version prescribed the app's
 * nine-hex amber palette and got back tasteful, bland cards; the palette is a
 * cage here, not a brand guarantee.
 *
 * The offer is required, never invented: a restaurant with no welcome
 * campaign is a broken state the signup route answers with a 500
 * (`requireWelcome`), and a printed card must not advertise a gift that is
 * neither configured nor claimable — the page shows why instead of a prompt.
 *
 * One SVG-specific rule matters: unlike the PNG download, `qrSvg` carries only
 * a thin built-in border and leans on the white backing its callers give it —
 * so the prompt makes the agent supply the quiet zone.
 */
export function qrPdfPrompt(opts: {
  restaurantName: string;
  signupUrl: string;
  offerDescription: string;
  address: string | null;
  /**
   * The partner business whose window this card hangs in, for a partner code's
   * card (decisions.md §53). It changes two lines — what the card is and where
   * it is read from — and nothing else, for the reason the rest of this prompt
   * is short.
   */
  partner?: { name: string } | null;
}): string {
  // Lowercased the way the VIP page renders it mid-sentence; how it is set on
  // the card is the agent's call.
  const offer = opts.offerDescription.toLowerCase();
  // Optional: a restaurant without a stored address gets no line at all,
  // rather than a blank for the agent to improvise into.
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
