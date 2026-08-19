import type { R2Bucket } from '@cloudflare/workers-types';

/**
 * Logo uploads. Stored in R2 under a random flat key and served publicly at
 * two addresses, because the pages and the emails need different things:
 *
 * - `/logos/<key>` — the pages. A key is random and never reused, so the
 *   object is cached immutably, and a page re-renders with the new key the
 *   moment the logo changes.
 * - `/<slug>/logo` — the emails, through `logoUrl()` below. An email is
 *   delivered once and kept for years, so it must name the restaurant, not
 *   an object: replacing the logo then updates mail already in inboxes, and
 *   removing it blanks them instead of breaking them. See that route.
 */

/**
 * The absolute URL an email puts in its `<img>`, or undefined when the
 * restaurant has no logo (the shell shows a monogram then). Built from the
 * request origin like every other link in mail — never `SITE_URL` — so a
 * preview or a local send points at the deployment that actually holds the
 * R2 object, not at production.
 */
export function logoUrl(
  origin: string,
  rest: { slug: string; logoKey: string | null | undefined }
): string | undefined {
  return rest.logoKey ? `${origin}/${rest.slug}/logo` : undefined;
}

// Raster only. An SVG is a document that can carry script, and these are
// served from our own origin to guests — the risk isn't worth the sharper
// logo. Maps the declared type to the extension and to what we store as the
// object's content type: `file.type` is client-supplied and must never be
// echoed back to a browser unchecked.
const ALLOWED: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp'
};

// Comfortably above any real logo, low enough that a bad upload can't sit in
// a Worker request for long.
const MAX_BYTES = 2 * 1024 * 1024;

export const LOGO_ACCEPT_ATTR = 'image/png,image/jpeg,image/webp';

export type LogoUpload =
  | { status: 'none' }
  | { status: 'invalid'; message: string }
  | { status: 'ok'; key: string; contentType: string; body: File };

/**
 * Validates a logo file from a multipart form field. An empty file input still
 * submits a File with size 0, which is "they didn't choose one", not an error.
 */
export function readLogoUpload(value: FormDataEntryValue | null): LogoUpload {
  if (!(value instanceof File) || value.size === 0) return { status: 'none' };
  const extension = ALLOWED[value.type];
  if (!extension) {
    return { status: 'invalid', message: 'Logo must be a PNG, JPEG or WebP image.' };
  }
  if (value.size > MAX_BYTES) {
    return { status: 'invalid', message: 'Logo must be 2 MB or smaller.' };
  }
  // Flat key: the /logos/[key] route param cannot contain a slash.
  return {
    status: 'ok',
    key: `${crypto.randomUUID()}.${extension}`,
    contentType: value.type,
    body: value
  };
}

/**
 * Stores the object. Read into an ArrayBuffer rather than handing R2 the File
 * directly: the DOM `File` and workers-types' `Blob` don't line up structurally
 * (their ReadableStream.getReader signatures differ), and an ArrayBuffer is
 * unambiguous to both. Bounded by MAX_BYTES, so the buffering is cheap.
 */
export async function putLogo(bucket: R2Bucket, upload: Extract<LogoUpload, { status: 'ok' }>) {
  await bucket.put(upload.key, await upload.body.arrayBuffer(), {
    httpMetadata: { contentType: upload.contentType }
  });
}

/**
 * Best-effort removal of a replaced logo. Never throws: the new logo is
 * already stored and referenced, so failing here leaves an orphaned object,
 * which is cheaper than failing a save that has otherwise succeeded.
 */
export async function deleteLogo(bucket: R2Bucket, key: string | null | undefined) {
  if (!key) return;
  try {
    await bucket.delete(key);
  } catch (e) {
    console.error(`logos: could not delete ${key}: ${e instanceof Error ? e.message : e}`);
  }
}
