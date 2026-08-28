import type { R2Bucket } from '@cloudflare/workers-types';
import { PALETTE } from './email/templates/layout';

/**
 * The printable QR PDF — a half-Letter table card an admin has designed
 * *outside* the app and uploaded here. No PDF library runs on workerd (the
 * same constraint that shaped qr-png.ts, decisions.md §33), so the app's part
 * is a prompt for whatever AI agent the admin uses, plus storage for the
 * result. Stored in the UPLOADS bucket like the logos, under a random flat
 * key, and served only through the admin-gated download endpoint.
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

/** What the pitch line promises when the welcome campaign is missing. */
export const OFFER_FALLBACK = 'a welcome gift on your next visit';

/**
 * The prompt an admin hands to an AI agent, together with the QR PNG from the
 * same page, to get the table card designed. The palette is PALETTE — the
 * hand-copied hex of the app's oklch tokens — so the printed card, the VIP
 * page it opens and the emails all draw from the one set of colours; the copy
 * lines are the VIP page's own.
 */
export function qrPdfPrompt(opts: {
  restaurantName: string;
  signupUrl: string;
  offerDescription: string | null;
}): string {
  // Lowercased the way the VIP page renders it mid-sentence.
  const offer = opts.offerDescription?.toLowerCase() || OFFER_FALLBACK;
  return `You are designing a print-ready PDF table card for a restaurant. I have attached the restaurant's signup QR code as a PNG — use it exactly as provided.

Deliverable: a single-page PDF, exactly 5.5 × 8.5 inches (half of a US Letter page, portrait). No bleed; keep all content at least 0.375 in from every edge. Output one PDF file and nothing else.

The QR code (non-negotiable):
- Place the attached PNG unmodified — do not recolor, redraw, distort, crop, round its corners, or overlay anything on it.
- It must sit on a white area and keep its built-in white margin (quiet zone).
- Print size at least 1.25 × 1.25 in.
- It encodes exactly this URL — do not regenerate or re-encode it: ${opts.signupUrl}

Look and feel — a warm printed menu card, matching the page the QR opens:
- Predominantly white / warm cream paper. Palette (use these, sparingly): cream background ${PALETTE.canvas}, card white ${PALETTE.card}, ink ${PALETTE.ink}, muted text ${PALETTE.muted}, hairline borders ${PALETTE.hairline}, amber accent ${PALETTE.amber}, deep amber for small text and borders ${PALETTE.amberInk}, pale amber fill ${PALETTE.amberTint}, near-black on amber ${PALETTE.onAmber}.
- Typography: an elegant display serif for the restaurant name (Fraunces if available, otherwise Georgia or similar); a clean sans-serif (Inter or Helvetica) for everything else. Embed all fonts and keep text as vector text, not rasterized.
- Signature details you may borrow: a small letterspaced uppercase eyebrow; a thin "menu rule" divider — two hairlines with a tiny ✦ or ◆ ornament between them; a soft rounded card panel with a hairline border.

Content, top to bottom:
1. Eyebrow: VIP CLUB (uppercase, letterspaced, deep amber).
2. Headline: ${opts.restaurantName} — in the display serif.
3. Pitch line: "Join the VIP club and get ${offer} — plus the occasional treat, only for VIPs."
4. The QR code, captioned "Scan me", with "Point your camera at the code · join the VIP club · one per guest" beneath it.
5. Small footer line: "Powered by CustomersFly".

Print quality: strong contrast, 300 DPI for any raster art, RGB is fine. Keep it uncluttered — this sits on a restaurant table and must be scannable from arm's length.`;
}
