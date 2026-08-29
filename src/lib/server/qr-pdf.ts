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

/**
 * The prompt an admin hands to an AI agent, together with the QR SVG from the
 * same page, to get the table card designed. The palette is PALETTE — the
 * hand-copied hex of the app's oklch tokens — so the printed card, the VIP
 * page it opens and the emails all draw from the one set of colours. It pins
 * only what must be true (the deliverable, the QR rules, what the card says,
 * the materials) and leaves the design itself to the agent.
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
}): string {
  // Lowercased the way the VIP page renders it mid-sentence; how it is set on
  // the card is the agent's call.
  const offer = opts.offerDescription.toLowerCase();
  // Optional: a restaurant without a stored address gets no line at all,
  // rather than a blank for the agent to improvise into.
  const address = opts.address
    ? `\n- The restaurant's address, somewhere quiet: ${opts.address}`
    : '';
  return `You are designing a printed table card for a restaurant. I have attached the restaurant's signup QR code as an SVG — vector, so it stays perfectly sharp at any size.

Deliverable: a single-page print-ready PDF, exactly 5.5 × 8.5 inches (half of a US Letter page, portrait). No bleed; keep content at least 0.375 in from the edges. Output one PDF file and nothing else.

The QR code (non-negotiable):
- Place the attached SVG as-is: same proportions, its black-on-white colors unchanged, nothing drawn over it, nothing re-generated.
- Set it on white and give it clear white margin on every side — at least the width of four of the code's small squares — and print it at least 1.25 × 1.25 in.
- It encodes exactly this URL — do not re-encode it: ${opts.signupUrl}

What the card has to say — how is up to you:
- The restaurant's name: ${opts.restaurantName}
- The offer — the reason anyone picks the card up: "${offer}"
- That scanning the code joins the restaurant's VIP club and claims the offer.${address}
- Somewhere small: "One per guest." and "Powered by CustomersFly".

The materials — the palette and type of the signup page the code opens:
- Warm ink-on-cream: cream ${PALETTE.canvas}, card white ${PALETTE.card}, ink ${PALETTE.ink}, muted text ${PALETTE.muted}, hairlines ${PALETTE.hairline}, bright amber ${PALETTE.amber}, deep amber ${PALETTE.amberInk}, pale amber ${PALETTE.amberTint}, near-black on amber ${PALETTE.onAmber}. Use them however the design wants.
- A characterful display serif (Fraunces if available, otherwise Georgia or similar) and a clean sans-serif (Inter or Helvetica). Embed all fonts and keep text as vector text, not rasterized.

Everything else is yours — layout, scale, hierarchy, ornament, illustration, wit. Take it somewhere with real personality: the kind of small, confident piece a good local print shop would be proud of, not a corporate flyer. It sits on a restaurant table, so it should land from across the room and scan from arm's length. Print quality: strong contrast, 300 DPI for any raster art, RGB is fine.`;
}
