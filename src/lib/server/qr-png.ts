import { encode } from 'uqr';

/**
 * The signup QR as PNG bytes, hand-encoded over uqr's module matrix: no raster
 * library runs on workerd, and `CompressionStream('deflate')` is zlib-wrapped,
 * which is exactly what IDAT holds. This is the download; `qrSvg` is the
 * on-page render, and they deliberately differ in the quiet zone.
 */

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
