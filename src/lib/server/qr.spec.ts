import { eq } from 'drizzle-orm';
import { encode } from 'uqr';
import { describe, expect, it } from 'vitest';
import { makeRestaurant } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { restaurant } from './db/schema.ts';
import { getUpload } from './uploads.ts';
import { cardPrompt, qrDownload, qrPng, qrSvg, removeCard, storeCard } from './qr.ts';

const URL_ = 'https://app.example.com/luigis/vip';

describe('signup codes', () => {
  it('draws the code dark on white as SVG', () => {
    const svg = qrSvg(URL_);
    expect(svg).toMatch(/^<svg/);
    expect(svg).toContain('<rect fill="#ffffff"');
    expect(svg).toContain('<path fill="#0c0a09"');
  });

  it('encodes a square greyscale PNG near the size asked for, at 300 DPI', async () => {
    const png = await qrPng(URL_, 1200);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(png.buffer);
    const [width, height] = [view.getUint32(16), view.getUint32(20)];
    expect(width).toBe(height);
    expect(width).toBeGreaterThanOrEqual(1200);
    expect(width).toBeLessThan(1300);
    expect(png[25]).toBe(0); // colour type: greyscale
    expect(new TextDecoder().decode(png.subarray(37, 41))).toBe('pHYs');
  });

  it('downloads as an attachment that no shared cache keeps', async () => {
    const response = await qrDownload(URL_, 'luigis-signup-qr', 'svg');
    expect(response.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="luigis-signup-qr.svg"',
    );
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('downloads an SVG with the four-module margin a printed code needs', async () => {
    const svg = await (await qrDownload(URL_, 'luigis-signup-qr', 'svg')).text();
    const modules = encode(URL_, { border: 0 }).size;
    // uqr draws each module ten units wide.
    expect(svg).toContain(`viewBox="0 0 ${(modules + 8) * 10} ${(modules + 8) * 10}"`);
    expect(svg).toContain('M40,40');
  });

  it('prompts for the offer in the restaurant’s own words and capitals', () => {
    const offer = 'Free BBQ platter from Theo’s';
    expect(
      cardPrompt({ restaurantName: 'Theo’s', signupUrl: URL_, address: null, offer }),
    ).toContain(`"${offer}"`);
  });

  it('writes no prompt without a welcome offer to print', () => {
    const base = { restaurantName: 'Luigi’s', signupUrl: URL_, address: null };
    expect(cardPrompt({ ...base, offer: undefined })).toBeNull();
    expect(cardPrompt({ ...base, offer: 'A free tiramisù' })).toContain(URL_);
  });
});

describe('stored cards', () => {
  const pdf = (body = '%PDF-1.7 card') => new File([body], 'card.pdf', { type: 'application/pdf' });

  test('stores a PDF, replaces it, and removes it', async ({ db }) => {
    const r = await makeRestaurant();
    const card = { of: 'restaurant', id: r.id } as const;
    const keyOf = async () =>
      (await db.select().from(restaurant).where(eq(restaurant.id, r.id)))[0].qrPdfKey;

    expect(await storeCard(card, null, pdf())).toEqual({ stored: true });
    const first = await keyOf();
    expect(await storeCard(card, first, pdf('%PDF-1.7 again'))).toEqual({ stored: true });
    const second = await keyOf();
    expect(await getUpload(first!)).toBeNull();
    expect(await getUpload(second!)).not.toBeNull();

    expect(await removeCard(card, second)).toBe(true);
    expect(await keyOf()).toBeNull();
    expect(await getUpload(second!)).toBeNull();
  });

  test('refuses a file that is not a PDF, whatever it claims, and no file at all', async ({
    db: _db,
  }) => {
    const r = await makeRestaurant();
    const card = { of: 'restaurant', id: r.id } as const;
    expect(await storeCard(card, null, pdf('<html>not a pdf'))).toHaveProperty('problem');
    expect(await storeCard(card, null, undefined)).toEqual({ problem: 'Choose a PDF file first.' });
  });
});
