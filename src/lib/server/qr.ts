import { error } from '@sveltejs/kit';
import { encode, renderSVG } from 'uqr';
import { signupUrl } from '$lib/guest-links';
import { partnerSignupUrl } from './partners';
import { getUpload, uploadResponse } from './uploads';

/**
 * Signup QR codes and printable cards: `qrSvg` for screens, `qrPng` for
 * downloads, and every QR or card download for the admin and the owner alike.
 */

/**
 * The code as an inline SVG, pinned dark on white (many scanners reject an
 * inverted code). Callers render it on a white backing, which supplies the
 * quiet zone.
 */
export function qrSvg(data: string): string {
  return renderSVG(data, { blackColor: '#0c0a09', whiteColor: '#ffffff' });
}

// The PNG is hand-encoded over uqr's module matrix: no raster library runs on
// workerd, and `CompressionStream('deflate')` is zlib-wrapped, which is
// exactly what IDAT holds.

/** 300 DPI expressed in PNG's own unit, pixels per metre (300 / 0.0254). */
const PIXELS_PER_METRE = 11811;

// Four modules, the QR spec's number, where `qrSvg` leaves uqr's default of
// one: the on-page render has a white card behind it, a downloaded file does not.
const QUIET_ZONE = 4;

const SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** One PNG chunk: length, type, body, CRC over the type and body together. */
function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(out.length - 4, crc32(out.subarray(4, out.length - 4)));
  return out;
}

// `BufferSource`: anything narrower makes `pipeThrough` unassignable.
async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const source = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    }
  });
  const compressed = source.pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(compressed).arrayBuffer());
}

/**
 * `targetPx` is rounded up to a whole number of pixels per module: a module
 * split across a pixel is a blurred edge a phone gives up on. 1200px is about
 * four inches at the 300 DPI the file declares.
 */
export async function qrPng(data: string, targetPx = 1200): Promise<Uint8Array<ArrayBuffer>> {
  const qr = encode(data, { border: QUIET_ZONE });
  const scale = Math.max(1, Math.ceil(targetPx / qr.size));
  const width = qr.size * scale;

  // 8-bit greyscale, one filter byte (0) per scanline then one byte per pixel.
  const stride = width + 1;
  const raw = new Uint8Array(stride * width);
  const row = new Uint8Array(stride);
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      row.fill(qr.data[y][x] ? 0x00 : 0xff, 1 + x * scale, 1 + (x + 1) * scale);
    }
    for (let repeat = 0; repeat < scale; repeat++) raw.set(row, (y * scale + repeat) * stride);
  }

  const header = new Uint8Array(13);
  const dims = new DataView(header.buffer);
  dims.setUint32(0, width);
  dims.setUint32(4, width);
  header[8] = 8; // bit depth
  header[9] = 0; // colour type 0, greyscale
  // The remaining three — compression, filter, interlace — are 0, as PNG requires.

  // pHYs, so print software opens the file at 300 DPI rather than guessing 72.
  const density = new Uint8Array(9);
  const perMetre = new DataView(density.buffer);
  perMetre.setUint32(0, PIXELS_PER_METRE);
  perMetre.setUint32(4, PIXELS_PER_METRE);
  density[8] = 1; // unit: metres

  const parts = [
    SIGNATURE,
    chunk('IHDR', header),
    chunk('pHYs', density),
    chunk('IDAT', await deflate(raw)),
    chunk('IEND', new Uint8Array(0))
  ];

  const png = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    png.set(part, at);
    at += part.length;
  }
  return png;
}

// Downloads. Real responses with a Content-Disposition, since Safari ignores
// `download` on `data:` URIs. Every one sits behind a guard, so none is a
// shared cache's to keep. Slugs and partner keys are validated free of quotes
// and newlines, so filenames need no escaping.

const PRIVATE = 'private, no-store';

/**
 * The signup QR as `{name}.png`, or `{name}.svg` under `?format=svg` for the
 * card designer: the restaurant's own code, or with `partnerKey` that
 * partner's `?via=` code.
 */
export async function signupQrFile(url: URL, slug: string, partnerKey?: string): Promise<Response> {
  const target = partnerKey
    ? partnerSignupUrl(url.origin, slug, partnerKey)
    : signupUrl(url.origin, slug);
  const name = partnerKey ? `${slug}-${partnerKey}-signup-qr` : `${slug}-signup-qr`;
  const svg = url.searchParams.get('format') === 'svg';
  return new Response(svg ? qrSvg(target) : await qrPng(target), {
    headers: {
      'content-type': svg ? 'image/svg+xml; charset=utf-8' : 'image/png',
      'content-disposition': `attachment; filename="${name}.${svg ? 'svg' : 'png'}"`,
      'cache-control': PRIVATE
    }
  });
}

/**
 * An uploaded card PDF: the restaurant's table card, or with `partnerKey`
 * that partner's window card. Its URL names the restaurant or partner, and
 * the key behind it changes on every upload, the other reason it is never cached.
 */
export async function cardPdfFile(
  platform: App.Platform | undefined,
  key: string | null,
  slug: string,
  partnerKey?: string
): Promise<Response> {
  if (!key) error(404, 'No card has been made yet.');
  const object = await getUpload(platform, key);
  if (!object) error(404, 'The card is no longer in storage.');

  const filename = partnerKey ? `${slug}-${partnerKey}-card.pdf` : `${slug}-table-card.pdf`;
  return uploadResponse(object, {
    'content-type': 'application/pdf',
    'content-disposition': `attachment; filename="${filename}"`,
    'cache-control': PRIVATE
  });
}

/**
 * The prompt an admin hands to an AI agent, with the QR SVG, to get the card
 * designed. Deliberately short and leaves colour to the agent: prescribing the
 * palette got back bland cards. The offer is required, never invented: with no
 * welcome offer there is no prompt, since a card printed then would advertise
 * a gift nobody can claim. The prompt makes the agent supply the quiet zone,
 * since `qrSvg` leans on the white backing its callers give it.
 */
export function cardPrompt(opts: {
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
