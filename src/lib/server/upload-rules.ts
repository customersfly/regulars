import type { Upload } from '#lib/server/uploads.js';

/**
 * What an uploaded file must be before it is stored: a logo (the admin's create form, and the
 * owner's Settings later) and a printable card PDF. Checked by its bytes where a browser's
 * claimed type could lie about something we serve from our own origin.
 */

export type Checked = { upload: Upload } | { problem: string } | { none: true };

// Raster only: an SVG can carry script, and logos are served from our origin.
const LOGO_TYPES: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/webp': 'webp'
};
export const LOGO_ACCEPT = Object.keys(LOGO_TYPES).join(',');
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

/** An empty file input submits a zero-byte file, which means "no logo". */
export function readLogo(file: File | null | undefined): Checked {
	if (!file || file.size === 0) return { none: true };
	const extension = LOGO_TYPES[file.type];
	if (!extension) return { problem: 'Choose a PNG, JPEG or WebP image for the logo.' };
	if (file.size > LOGO_MAX_BYTES) return { problem: 'Choose a logo of 2 MB or less.' };
	return {
		upload: { key: `logo-${crypto.randomUUID()}.${extension}`, contentType: file.type, body: file }
	};
}

export const CARD_ACCEPT = 'application/pdf,.pdf';
const CARD_MAX_BYTES = 10 * 1024 * 1024;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

/** A card PDF, known by its first bytes rather than the browser's claim. */
export async function readCardPdf(file: File | null | undefined): Promise<Checked> {
	if (!file || file.size === 0) return { none: true };
	if (file.size > CARD_MAX_BYTES) return { problem: 'Choose a PDF of 10 MB or less.' };
	const body = await file.arrayBuffer();
	const head = new Uint8Array(body, 0, Math.min(PDF_MAGIC.length, body.byteLength));
	if (PDF_MAGIC.some((byte, i) => head[i] !== byte)) {
		return { problem: 'That file is not a PDF. Export the card as a PDF and choose it again.' };
	}
	return {
		upload: { key: `card-${crypto.randomUUID()}.pdf`, contentType: 'application/pdf', body }
	};
}
