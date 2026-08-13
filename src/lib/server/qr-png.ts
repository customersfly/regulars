import { encode } from 'uqr';

/**
 * The signup QR as PNG bytes.
 *
 * Hand-encoded because there is nothing to encode it with: `uqr` renders SVG
 * only, and every raster library that would do this in one line — sharp, canvas,
 * resvg — is a native binary that does not run on workerd. What `uqr` does give
 * is `encode()`, a boolean module matrix, and a PNG of a QR code is about the
 * easiest image there is to write by hand: no palette, no filtering worth the
 * name, and `CompressionStream('deflate')` is the whole compressor, since its
 * output is zlib-wrapped and that is exactly what IDAT holds. A typical signup
 * URL lands around 1220px and 20 KB.
 *
 * This is the download; `qrSvg` in `./qr.ts` is the on-page render. They differ
 * in one thing on purpose — the quiet zone, see below.
 */

/** 300 DPI expressed in PNG's own unit, pixels per metre (300 / 0.0254). */
const PIXELS_PER_METRE = 11811;

/**
 * The white margin around the code, in modules.
 *
 * Four, the number the QR spec asks for, where `qrSvg` leaves uqr's default of
 * one. The on-page render borrows its quiet zone from the white card behind it;
 * a downloaded file has no card and gets dropped onto a poster, a dark slide, a
 * photo of a table. The margin has to be inside the image or the code stops
 * scanning as soon as someone puts it somewhere we did not choose.
 */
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

// `BufferSource` rather than `Uint8Array` is what `CompressionStream` accepts,
// and typing the source as anything narrower makes `pipeThrough` unassignable.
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
 * @param targetPx the width to aim for. The result is a whole number of pixels
 * per module and so never exactly `targetPx`: a module split across a
 * fractional pixel boundary is a blurred edge, and a blurred edge at print size
 * is a code a phone gives up on. Rounded up rather than down, because a printer
 * downsampling an image costs nothing and upsampling one costs sharpness.
 * 1200px is roughly four inches at the 300 DPI the file declares.
 */
export async function qrPng(data: string, targetPx = 1200): Promise<Uint8Array<ArrayBuffer>> {
  const qr = encode(data, { border: QUIET_ZONE });
  const scale = Math.max(1, Math.ceil(targetPx / qr.size));
  const width = qr.size * scale;

  // 8-bit greyscale: one filter byte per scanline (0, "no filter" — the rows are
  // runs of two values and deflate handles them without help), then one byte per
  // pixel. Each module row is built once and copied `scale` times.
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

  // pHYs, so a print shop's software opens the file at 300 DPI rather than
  // guessing 72 and offering a four-inch code as a seventeen-inch one.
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
