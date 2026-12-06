import { describe, expect, it } from 'vitest';
import { readCardPdf, readLogo } from './upload-rules.ts';

const file = (bytes: BlobPart, type: string, name = 'f') => new File([bytes], name, { type });

describe('readLogo', () => {
	it.each([
		['no file', undefined, 'none'],
		['an empty input', file('', ''), 'none'],
		['a PNG', file('x', 'image/png'), 'upload'],
		['a WebP', file('x', 'image/webp'), 'upload'],
		['an SVG, which can carry script', file('<svg/>', 'image/svg+xml'), 'problem'],
		['over 2 MB', file(new Uint8Array(2 * 1024 * 1024 + 1), 'image/jpeg'), 'problem']
	])('%s', (_, input, outcome) => {
		expect(readLogo(input)).toHaveProperty(outcome);
	});

	it('names the stored object by its checked type', () => {
		const checked = readLogo(file('x', 'image/jpeg'));
		expect(checked).toMatchObject({
			upload: { key: expect.stringMatching(/^logo-[\w-]+\.jpg$/), contentType: 'image/jpeg' }
		});
	});
});

describe('readCardPdf', () => {
	it.each([
		['a PDF by its bytes', file('%PDF-1.4 x', ''), 'upload'],
		['a page claiming to be a PDF', file('<html>', 'application/pdf'), 'problem'],
		['over 10 MB', file(new Uint8Array(10 * 1024 * 1024 + 1), 'application/pdf'), 'problem']
	])('%s', async (_, input, outcome) => {
		expect(await readCardPdf(input)).toHaveProperty(outcome);
	});
});
