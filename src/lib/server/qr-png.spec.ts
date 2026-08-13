import { describe, expect, it } from 'vitest';
import { encode } from 'uqr';
import { qrPng } from './qr-png';

/**
 * The file this module writes is one nobody reviews by eye: a QR code looks
 * plausible transposed, off by a module, or with its quiet zone eaten, and the
 * first person to find out is a guest whose phone will not scan the table tent.
 * So these specs decode the PNG back to a module matrix and compare it to the
 * one uqr produced, rather than trusting that it renders.
 *
 * What they deliberately do not assert is the bytes. Deflate output is not a
 * contract — a Node or workerd zlib change may shorten it tomorrow — so a golden
 * file or a length check here would be a test of the runtime, failing on a day
 * nothing about this module changed.
 */

const URL_ = 'https://customersfly.com/trattoria-sole/vip';
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** CRC-32/ISO-HDLC, written the slow bitwise way so it shares no code with the module. */
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c ^= byte;
    for (let bit = 0; bit < 8; bit++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

type Chunk = { type: string; body: Uint8Array<ArrayBuffer>; crcOk: boolean };

/** Walks the chunk list, and throws if the file does not end exactly where it should. */
function chunksOf(png: Uint8Array<ArrayBuffer>): Chunk[] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: Chunk[] = [];
  let at = 8;
  while (at < png.length) {
    const length = view.getUint32(at);
    const end = at + 8 + length;
    if (end + 4 > png.length) throw new Error('chunk runs past the end of the file');
    out.push({
      type: String.fromCharCode(...png.subarray(at + 4, at + 8)),
      body: png.subarray(at + 8, end),
      // The CRC covers the type and the body — not the length. Getting that
      // range wrong is the classic hand-rolled-PNG bug.
      crcOk: view.getUint32(end) === crc32(png.subarray(at + 4, end))
    });
    at = end + 4;
  }
  return out;
}

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const source = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    }
  });
  const out = source.pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function bodyOf(png: Uint8Array<ArrayBuffer>, type: string): Uint8Array<ArrayBuffer> {
  const found = chunksOf(png).find((c) => c.type === type);
  if (!found) throw new Error(`no ${type} chunk`);
  return found.body;
}

/** The pixels, without the per-scanline filter byte, as [y][x]. */
async function pixelsOf(png: Uint8Array<ArrayBuffer>): Promise<Uint8Array[]> {
  const header = bodyOf(png, 'IHDR');
  const dims = new DataView(header.buffer, header.byteOffset);
  const width = dims.getUint32(0);
  const height = dims.getUint32(4);
  const raw = await inflate(bodyOf(png, 'IDAT'));
  expect(raw.length).toBe(height * (width + 1));

  const rows: Uint8Array[] = [];
  for (let y = 0; y < height; y++) {
    const at = y * (width + 1);
    // Filter 0 (None) on every line — anything else and the samples below are
    // deltas, not pixels, and the comparison would be meaningless.
    expect(raw[at]).toBe(0);
    rows.push(raw.subarray(at + 1, at + 1 + width));
  }
  return rows;
}

describe('qrPng', () => {
  it('is a PNG whose chunks are in order and all check out', async () => {
    const png = await qrPng(URL_);

    expect([...png.subarray(0, 8)]).toEqual(SIGNATURE);
    const chunks = chunksOf(png);
    expect(chunks.map((c) => c.type)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    expect(chunks.every((c) => c.crcOk)).toBe(true);
  });

  it('declares 8-bit greyscale at the size it actually drew', async () => {
    const png = await qrPng(URL_, 1200);
    const { size } = encode(URL_, { border: 4 });
    const header = bodyOf(png, 'IHDR');
    const view = new DataView(header.buffer, header.byteOffset);

    const width = view.getUint32(0);
    expect(width).toBe(view.getUint32(4)); // square
    expect(width % size).toBe(0); // whole modules, never a fractional one
    expect(width).toBeGreaterThanOrEqual(1200); // rounded up, so never below the target
    expect([...header.subarray(8)]).toEqual([8, 0, 0, 0, 0]);
  });

  it('claims 300 DPI, so a print shop opens it at the size it is meant to be', async () => {
    const density = bodyOf(await qrPng(URL_), 'pHYs');
    const view = new DataView(density.buffer, density.byteOffset);

    expect(view.getUint32(0)).toBe(11811);
    expect(view.getUint32(4)).toBe(11811);
    expect(density[8]).toBe(1); // the unit is metres
  });

  it('draws the module matrix uqr produced, the right way round', async () => {
    // The real assertion. A transposed matrix still looks like a QR code, and
    // scans as a different one — or as nothing.
    const png = await qrPng(URL_);
    const rows = await pixelsOf(png);
    const { size, data } = encode(URL_, { border: 4 });
    const scale = rows.length / size;

    const decoded = Array.from({ length: size }, (_, row) =>
      Array.from(
        { length: size },
        // Sample the centre of each module, which also catches an off-by-one
        // in the scaling that a corner sample would sit just inside.
        (_, col) => rows[Math.floor((row + 0.5) * scale)][Math.floor((col + 0.5) * scale)] === 0
      )
    );

    expect(decoded).toEqual(data);
  });

  it('carries its own four-module quiet zone, which the on-page SVG does not', async () => {
    // qrSvg leaves uqr's default border of 1 and relies on the white card behind
    // it. A downloaded file is dropped onto backgrounds we never chose, so the
    // margin has to be in the image — and this is the assertion that notices if
    // someone later "shares the options" between the two renderers.
    const png = await qrPng(URL_);
    const rows = await pixelsOf(png);
    const bare = encode(URL_, { border: 0 }).size;
    const bordered = encode(URL_, { border: 4 }).size;
    const scale = rows.length / bordered;
    const margin = 4 * scale;

    expect(bordered - bare).toBe(8); // four modules on each side

    const white = (row: Uint8Array) => row.every((px) => px === 0xff);
    expect(rows.slice(0, margin).every(white)).toBe(true);
    expect(rows.slice(-margin).every(white)).toBe(true);
    expect(rows.every((row) => white(row.subarray(0, margin)))).toBe(true);
    expect(rows.every((row) => white(row.subarray(-margin)))).toBe(true);
  });

  it('still draws a legible code when the target is smaller than the matrix', async () => {
    // One pixel per module is the floor: an image narrower than the code has no
    // code in it, and `targetPx` is a request, not a promise.
    const png = await qrPng(URL_, 4);
    const { size } = encode(URL_, { border: 4 });
    const header = bodyOf(png, 'IHDR');

    expect(new DataView(header.buffer, header.byteOffset).getUint32(0)).toBe(size);
  });

  it('grows the matrix, not the modules, when the payload gets longer', async () => {
    const long = `${URL_}?${'x'.repeat(300)}`;
    const wide = encode(long, { border: 4 }).size;

    expect(wide).toBeGreaterThan(encode(URL_, { border: 4 }).size);
    const header = bodyOf(await qrPng(long), 'IHDR');
    const width = new DataView(header.buffer, header.byteOffset).getUint32(0);

    expect(width % wide).toBe(0);
    expect(width).toBeGreaterThanOrEqual(1200);
  });
});
