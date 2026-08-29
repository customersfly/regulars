import { describe, expect, it } from 'vitest';
import { OFFER_FALLBACK, qrPdfPrompt, readQrPdfUpload } from './qr-pdf';

function pdfFile(content: BlobPart[] = ['%PDF-1.7\nfake body'], name = 'card.pdf'): File {
  return new File(content, name, { type: 'application/pdf' });
}

describe('readQrPdfUpload', () => {
  it('treats a missing or empty field as "none chosen", not an error', async () => {
    expect(await readQrPdfUpload(null)).toEqual({ status: 'none' });
    expect(await readQrPdfUpload('a-string')).toEqual({ status: 'none' });
    // An empty file input still submits a File with size 0.
    expect(await readQrPdfUpload(new File([], 'card.pdf'))).toEqual({ status: 'none' });
  });

  it('rejects a file over the size cap before reading it', async () => {
    const big = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'card.pdf');
    const result = await readQrPdfUpload(big);
    expect(result).toEqual({ status: 'invalid', message: 'The PDF must be 10 MB or smaller.' });
  });

  it('decides by the %PDF- magic bytes, not the client-supplied type', async () => {
    // A PNG renamed to .pdf, declared as application/pdf: the declared type
    // is a lie and must not be what we trust.
    const fake = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])], 'card.pdf', {
      type: 'application/pdf'
    });
    expect(await readQrPdfUpload(fake)).toEqual({ status: 'invalid', message: "That file isn't a PDF." });

    // The reverse: real PDF bytes under an empty type (some browsers) pass.
    const real = new File(['%PDF-1.4\n…'], 'card.pdf', { type: '' });
    expect((await readQrPdfUpload(real)).status).toBe('ok');
  });

  it('rejects a file shorter than the signature', async () => {
    expect((await readQrPdfUpload(new File(['%PD'], 'card.pdf'))).status).toBe('invalid');
  });

  it('returns a flat prefixed key and the bytes it already read', async () => {
    const result = await readQrPdfUpload(pdfFile());
    if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
    // Flat (no slash) because an R2 route param cannot contain one; prefixed
    // so a bucket listing tells PDFs from logos.
    expect(result.key).toMatch(/^qr-pdf-[0-9a-f-]{36}\.pdf$/);
    expect(new TextDecoder().decode(result.body)).toBe('%PDF-1.7\nfake body');
  });
});

describe('qrPdfPrompt', () => {
  const opts = {
    restaurantName: 'Bella Vista Kitchen',
    signupUrl: 'https://test.local/bella-vista-kitchen/vip',
    offerDescription: 'A free Tiramisù on your next visit',
    address: '12 Leonard St, Belmont, MA 02478'
  };

  it('carries the load-bearing lines an agent must not lose', () => {
    const prompt = qrPdfPrompt(opts);
    // The exact URL, so the agent never re-encodes a different one.
    expect(prompt).toContain('https://test.local/bella-vista-kitchen/vip');
    expect(prompt).toContain('Bella Vista Kitchen');
    // The offer is the headline, handed over lowercased the way the VIP page
    // renders it mid-sentence.
    expect(prompt).toContain('"a free tiramisù on your next visit"');
    // The physical spec and the palette anchor.
    expect(prompt).toContain('5.5 × 8.5 inches');
    expect(prompt).toContain('#f3b033');
    expect(prompt).toContain('Powered by CustomersFly');
    // The SVG download has no baked-in quiet zone, so the prompt must be the
    // thing that demands one.
    expect(prompt).toContain('as an SVG');
    expect(prompt).toContain('white margin on every side');
  });

  it('falls back to generic offer wording when there is no welcome campaign', () => {
    const prompt = qrPdfPrompt({ ...opts, offerDescription: null });
    expect(prompt).toContain(`"${OFFER_FALLBACK}"`);
  });

  it('treats an empty description like a missing one', () => {
    const prompt = qrPdfPrompt({ ...opts, offerDescription: '' });
    expect(prompt).toContain(`"${OFFER_FALLBACK}"`);
  });

  it('puts the address on the card, and omits the line entirely without one', () => {
    expect(qrPdfPrompt(opts)).toContain('12 Leonard St, Belmont, MA 02478');
    // No blank for the agent to improvise into.
    expect(qrPdfPrompt({ ...opts, address: null })).not.toContain('address');
  });
});
