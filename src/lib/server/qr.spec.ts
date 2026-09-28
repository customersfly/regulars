import { describe, expect, it } from 'vitest';
import { encode } from 'uqr';
import { cardPrompt, qrPng } from './qr';

// These specs decode the PNG back to a module matrix and compare it to uqr's.
// They deliberately do not assert the bytes: deflate output is not a contract.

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
      // The CRC covers the type and the body, not the length.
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
    // Filter 0 (None) on every line, or the samples are deltas, not pixels.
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

  it('declares 8-bit greyscale at the size it drew, in whole modules at or above the target', async () => {
    // A longer payload grows the matrix, not the modules; a target smaller
    // than the matrix still gets one pixel per module, since `targetPx` is a
    // request, not a promise.
    const long = `${URL_}?${'x'.repeat(300)}`;
    const cases = [
      { data: URL_, target: 1200, floor: 1200 },
      { data: long, target: 1200, floor: 1200 },
      { data: URL_, target: 4, floor: encode(URL_, { border: 4 }).size }
    ];
    expect(encode(long, { border: 4 }).size).toBeGreaterThan(encode(URL_, { border: 4 }).size);

    for (const { data, target, floor } of cases) {
      const { size } = encode(data, { border: 4 });
      const header = bodyOf(await qrPng(data, target), 'IHDR');
      const view = new DataView(header.buffer, header.byteOffset);
      const width = view.getUint32(0);

      expect(width).toBe(view.getUint32(4)); // square
      expect(width % size).toBe(0); // whole modules, never a fractional one
      expect(width).toBeGreaterThanOrEqual(floor); // rounded up, so never below the target
      expect(width).toBeLessThan(floor + size); // and by less than a module per side
      expect([...header.subarray(8)]).toEqual([8, 0, 0, 0, 0]);
    }
  });

  it('claims 300 DPI, so a print shop opens it at the size it is meant to be', async () => {
    const density = bodyOf(await qrPng(URL_), 'pHYs');
    const view = new DataView(density.buffer, density.byteOffset);

    expect(view.getUint32(0)).toBe(11811);
    expect(view.getUint32(4)).toBe(11811);
    expect(density[8]).toBe(1); // the unit is metres
  });

  it('draws the module matrix uqr produced, the right way round', async () => {
    // A transposed matrix still looks like a QR code and scans as a different one.
    const png = await qrPng(URL_);
    const rows = await pixelsOf(png);
    const { size, data } = encode(URL_, { border: 4 });
    const scale = rows.length / size;

    const decoded = Array.from({ length: size }, (_, row) =>
      Array.from(
        { length: size },
        // The centre of each module also catches an off-by-one in the scaling.
        (_, col) => rows[Math.floor((row + 0.5) * scale)][Math.floor((col + 0.5) * scale)] === 0
      )
    );

    expect(decoded).toEqual(data);
  });

  it('carries its own four-module quiet zone, which the on-page SVG does not', async () => {
    // A downloaded file lands on backgrounds we never chose; this fails if the
    // two renderers' options are ever shared.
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
});

describe('cardPrompt', () => {
  const opts = {
    restaurantName: 'Bella Vista Kitchen',
    signupUrl: 'https://test.local/bella-vista-kitchen/vip',
    offerDescription: 'A free Tiramisù on your next visit',
    address: '12 Leonard St, Belmont, MA 02478'
  };

  // The wording is the prompt's to tune; these pin what the card must carry.

  it('carries the facts an agent must not lose, and the address only when there is one', () => {
    const prompt = cardPrompt(opts)!;
    for (const fact of [opts.signupUrl, opts.restaurantName, opts.address, 'CustomersFly']) {
      expect(prompt).toContain(fact);
    }
    // Quoted and lowercased, the way the VIP page renders it mid-sentence.
    expect(prompt).toContain('"a free tiramisù on your next visit"');
    // The print size, and a quiet zone: the SVG download has none baked in.
    expect(prompt).toMatch(/5\.5 × 8\.5 in/);
    expect(prompt).toMatch(/SVG/);
    expect(prompt).toMatch(/margin/);
    // Colour is deliberately the agent's: no hex codes in the prompt.
    expect(prompt).not.toMatch(/#[0-9a-f]{6}/i);
    // No blank for the agent to improvise into.
    expect(cardPrompt({ ...opts, address: null })).not.toMatch(/address/i);
  });

  it('is withheld without a welcome offer, rather than inventing one', () => {
    expect(cardPrompt({ ...opts, offerDescription: undefined })).toBeNull();
    expect(cardPrompt({ ...opts, offerDescription: '  ' })).toBeNull();
  });

  it('makes a partner’s card a window card that names the partner, and changes nothing else', () => {
    const partnerUrl = 'https://test.local/bella-vista-kitchen/vip?via=main-street-barber';
    const table = cardPrompt(opts)!;
    const windowCard = cardPrompt({
      ...opts,
      signupUrl: partnerUrl,
      partner: { name: 'Main Street Barber' }
    })!;

    expect(table).toMatch(/table card/);
    expect(windowCard).toMatch(/window card/);
    expect(windowCard).not.toMatch(/table/);
    expect(windowCard).toContain('Main Street Barber');
    expect(windowCard).toContain(partnerUrl);
    // Only the piece and its setting differ: every other line is the table card's.
    const lines = (prompt: string) => new Set(prompt.split('\n'));
    const changed = [...lines(windowCard)].filter((line) => !lines(table).has(line));
    expect(changed.length).toBeLessThanOrEqual(3);
  });
});
