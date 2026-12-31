import { describe, expect, it } from 'vitest';
import { readCardPdf, readLogo } from './upload-rules.ts';

const file = (bytes: BlobPart, type: string, name = 'f') => new File([bytes], name, { type });
/** `start` and then `extra` more bytes, so only the size can refuse it. */
const padded = (start: BlobPart, extra: number) => new Blob([start, new Uint8Array(extra)]);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]); // RIFF, size, WEBP

describe('readLogo', () => {
  it.each([
    ['no file', undefined, 'none'],
    ['an empty input', file('', ''), 'none'],
    ['a PNG by its bytes', file(PNG, ''), 'upload'],
    ['a WebP by its bytes', file(WEBP, 'image/png'), 'upload'],
    ['a page claiming to be a PNG', file('<html>', 'image/png'), 'problem'],
    ['an SVG, which can carry script', file('<svg/>', 'image/svg+xml'), 'problem'],
    ['a PNG over 2 MB', file(padded(PNG, 2 * 1024 * 1024), 'image/png'), 'problem'],
  ])('%s', async (_, input, outcome) => {
    expect(await readLogo(input)).toHaveProperty(outcome);
  });

  it('names and types the stored object by its bytes, not the browser’s claim', async () => {
    const checked = await readLogo(file(JPEG, 'image/png'));
    expect(checked).toMatchObject({
      upload: { key: expect.stringMatching(/^logo-[\w-]+\.jpg$/), contentType: 'image/jpeg' },
    });
  });
});

describe('readCardPdf', () => {
  it.each([
    ['a PDF by its bytes', file('%PDF-1.4 x', ''), 'upload'],
    ['a page claiming to be a PDF', file('<html>', 'application/pdf'), 'problem'],
    ['a PDF over 10 MB', file(padded('%PDF-', 10 * 1024 * 1024), 'application/pdf'), 'problem'],
  ])('%s', async (_, input, outcome) => {
    expect(await readCardPdf(input)).toHaveProperty(outcome);
  });
});
