import { error } from '@sveltejs/kit';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { encode, renderSVG } from 'uqr';
import { brand } from '#lib/brand.js';
import { signupUrl } from '#lib/guest-links.js';
import { db } from '#lib/server/db/index.js';
import {
  campaign,
  offerTemplate,
  partner,
  restaurant,
  type Restaurant,
} from '#lib/server/db/schema.js';
import { partnerSignupUrl, type Partner } from '#lib/server/partners.js';
import { getUpload, removeUpload, replaceUpload, uploadResponse } from '#lib/server/uploads.js';
import { readCardPdf } from '#lib/server/upload-rules.js';

/**
 * Signup QR codes and their printable cards: `qrSvg` for screens, `qrPng` for downloads, and
 * the stored card PDFs of the restaurant's tables and each partner's window.
 */

/**
 * The code as SVG, dark on white (many scanners refuse an inverted code). One module of margin
 * is enough on screen, where the code sits on a white card.
 */
export function qrSvg(data: string, border = 1): string {
  return renderSVG(data, { border, blackColor: '#0c0a09', whiteColor: '#ffffff' });
}

// The PNG is hand-encoded over uqr's module matrix: no raster library runs on workerd, and
// `CompressionStream('deflate')` is zlib-wrapped, which is exactly what IDAT holds.

const PIXELS_PER_METRE = 11811; // 300 DPI
// The spec's four modules: a downloaded file has no white card around it.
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

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(out.length - 4, crc32(out.subarray(4, out.length - 4)));
  return out;
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const compressed = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(compressed).arrayBuffer());
}

/**
 * The code as a greyscale PNG about `targetPx` wide, a whole number of pixels per module (a
 * module split across pixels is a blurred edge a phone gives up on), declared at 300 DPI.
 */
export async function qrPng(data: string, targetPx = 1200): Promise<Uint8Array<ArrayBuffer>> {
  const qr = encode(data, { border: QUIET_ZONE });
  const scale = Math.max(1, Math.ceil(targetPx / qr.size));
  const width = qr.size * scale;

  // One filter byte (0) per scanline, then one byte per pixel.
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
  header[8] = 8; // bit depth; colour type, compression, filter and interlace stay 0

  const density = new Uint8Array(9);
  const perMetre = new DataView(density.buffer);
  perMetre.setUint32(0, PIXELS_PER_METRE);
  perMetre.setUint32(4, PIXELS_PER_METRE);
  density[8] = 1; // metres

  const parts = [
    SIGNATURE,
    chunk('IHDR', header),
    chunk('pHYs', density),
    chunk('IDAT', await deflate(raw)),
    chunk('IEND', new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    png.set(part, at);
    at += part.length;
  }
  return png;
}

// Downloads sit behind a guard, so no shared cache keeps them. Slugs and partner keys are
// validated free of quotes and newlines, so filenames need no escaping.
const PRIVATE = 'private, no-store';

/** A signup code as a PNG, or as SVG for a card designer. */
export async function qrDownload(
  target: string,
  name: string,
  format: 'png' | 'svg',
): Promise<Response> {
  const svg = format === 'svg';
  return new Response(svg ? qrSvg(target, QUIET_ZONE) : await qrPng(target), {
    headers: {
      'content-type': svg ? 'image/svg+xml; charset=utf-8' : 'image/png',
      'content-disposition': `attachment; filename="${name}.${format}"`,
      'cache-control': PRIVATE,
    },
  });
}

/** The restaurant's or a partner's code: its target URL and its download's file name. */
export function signupCode(
  origin: string,
  r: Pick<Restaurant, 'slug'>,
  p?: Pick<Partner, 'key'>,
): { url: string; name: string } {
  return p
    ? { url: partnerSignupUrl(origin, r.slug, p.key), name: `${r.slug}-${p.key}-signup-qr` }
    : { url: signupUrl(origin, r.slug), name: `${r.slug}-signup-qr` };
}

/** A stored card PDF: `{slug}-table-card.pdf`, or a partner's `{slug}-{key}-card.pdf`. */
export async function cardDownload(
  r: Pick<Restaurant, 'slug' | 'qrPdfKey'>,
  p?: Pick<Partner, 'key' | 'qrPdfKey'>,
): Promise<Response> {
  const key = p ? p.qrPdfKey : r.qrPdfKey;
  if (!key) error(404, 'No card has been uploaded yet.');
  const object = await getUpload(key);
  if (!object) error(404, 'The card is no longer in storage. Upload it again.');
  const filename = p ? `${r.slug}-${p.key}-card.pdf` : `${r.slug}-table-card.pdf`;
  return uploadResponse(object, {
    'content-type': 'application/pdf',
    'content-disposition': `attachment; filename="${filename}"`,
    'cache-control': PRIVATE,
  });
}

/** Which card a stored PDF belongs to: the restaurant's table card or one partner's. */
export type Card = { of: 'restaurant'; id: string } | { of: 'partner'; id: string };

function pointCard(card: Card, key: string | null) {
  const values = { qrPdfKey: key, qrPdfUploadedAt: key ? new Date() : null };
  return card.of === 'restaurant'
    ? db().update(restaurant).set(values).where(eq(restaurant.id, card.id))
    : db().update(partner).set(values).where(eq(partner.id, card.id));
}

/** Stores a card's PDF, replacing the one it had. */
export async function storeCard(
  card: Card,
  oldKey: string | null,
  file: File | undefined,
): Promise<{ stored: true } | { problem: string }> {
  const checked = await readCardPdf(file);
  if ('none' in checked) return { problem: 'Choose a PDF file first.' };
  if ('problem' in checked) return { problem: checked.problem };
  const failed = await replaceUpload(
    checked.upload,
    () => pointCard(card, checked.upload.key),
    oldKey,
  );
  return failed ? { problem: 'The PDF could not be saved just now. Try again.' } : { stored: true };
}

/** Removes a card's PDF. A card already gone is the outcome asked for. */
export async function removeCard(card: Card, oldKey: string | null): Promise<boolean> {
  return !oldKey || removeUpload(oldKey, () => pointCard(card, null));
}

/** The welcome's first live gift: what a printed card offers. */
async function welcomeOffer(restaurantId: string): Promise<string | undefined> {
  const [row] = await db()
    .select({ description: offerTemplate.description })
    .from(offerTemplate)
    .innerJoin(campaign, eq(campaign.id, offerTemplate.campaignId))
    .where(
      and(
        eq(campaign.restaurantId, restaurantId),
        eq(campaign.type, 'welcome'),
        isNull(offerTemplate.retiredAt),
      ),
    )
    .orderBy(asc(offerTemplate.position))
    .limit(1);
  return row?.description;
}

/**
 * Everything the print page shows for one code: the code, where it points, the stored card and
 * the prompt an operator gives an AI agent to design one.
 */
export async function printable(
  origin: string,
  r: Pick<Restaurant, 'id' | 'name' | 'slug' | 'address' | 'qrPdfKey' | 'qrPdfUploadedAt'>,
  p?: Pick<Partner, 'id' | 'name' | 'key' | 'qrPdfKey' | 'qrPdfUploadedAt'>,
) {
  const code = signupCode(origin, r, p);
  const pdf = p ?? r;
  return {
    card: { of: p ? 'partner' : 'restaurant', id: p?.id ?? r.id } as Card,
    url: code.url,
    svg: qrSvg(code.url),
    pdf: { uploaded: pdf.qrPdfKey !== null, uploadedAt: pdf.qrPdfUploadedAt },
    prompt: cardPrompt({
      restaurantName: r.name,
      signupUrl: code.url,
      offer: await welcomeOffer(r.id),
      address: r.address,
      partnerName: p?.name,
    }),
  };
}

/**
 * The prompt for an AI agent, given with the QR SVG, to design the card. Short, and colour is
 * left to the agent: prescribing a palette got back bland cards. No welcome offer, no prompt:
 * a card printed then would advertise a gift nobody can claim.
 */
export function cardPrompt(opts: {
  restaurantName: string;
  signupUrl: string;
  offer: string | undefined;
  address: string | null;
  /** The partner business whose window this card hangs in. */
  partnerName?: string;
}): string | null {
  const offer = opts.offer?.trim();
  if (!offer) return null;
  const address = opts.address ? `\n- Somewhere quiet, the address: ${opts.address}` : '';
  const piece = opts.partnerName ? 'window card' : 'table card';
  const setting = opts.partnerName
    ? `It hangs in the window of ${opts.partnerName}, a local business that partners with ${opts.restaurantName}. It has to be readable from the pavement and scannable from arm's length.`
    : "It lives on a restaurant table. It has to be readable across the room and scannable from arm's length.";
  return `Design a printed ${piece} for ${opts.restaurantName}: one print-ready PDF, exactly 5.5 × 8.5 inches, portrait, and nothing else.

Give it the energy of a great window poster from a local print shop: bold, warm, impossible to ignore, not a corporate flyer. Use few words, set big enough to read from a distance. No em dashes. Colour, type and layout are yours; just keep text as embedded vector fonts.

The QR code, the only untouchable part:
- Place the attached SVG as-is: never redrawn, recoloured or re-encoded, black on a white panel with clear white margin (at least four of its small squares wide), printed at 1.25 in or larger. It encodes exactly ${opts.signupUrl}

The card must get across:
- The offer, as the star: "${offer}"
- Scanning the code joins ${opts.restaurantName}'s VIP club and claims it.${address}
- Small print: "One per guest · Powered by ${brand.name}".

${setting}`;
}
