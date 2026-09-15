import type { R2Bucket } from '@cloudflare/workers-types';

// Logos are served at two addresses: `/logos/<key>` for the pages (immutable,
// random key) and `/<slug>/logo` for the emails, which outlive the object.

/**
 * The absolute URL an email puts in its `<img>`, or undefined when the
 * restaurant has no logo. Built from the request origin, never `SITE_URL`, so a
 * preview points at the deployment that actually holds the object.
 */
export function logoUrl(
  origin: string,
  rest: { slug: string; logoKey: string | null | undefined }
): string | undefined {
  return rest.logoKey ? `${origin}/${rest.slug}/logo` : undefined;
}

// Raster only: an SVG can carry script and these are served from our origin.
// `file.type` is client-supplied and must never be echoed back unchecked.
const ALLOWED: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp'
};

const MAX_BYTES = 2 * 1024 * 1024;

export const LOGO_ACCEPT_ATTR = 'image/png,image/jpeg,image/webp';

export type LogoUpload =
  | { status: 'none' }
  | { status: 'invalid'; message: string }
  | { status: 'ok'; key: string; contentType: string; body: File };

/** Validates a logo file from a multipart form field. An empty input submits a File with size 0. */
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
 * Stores the object. Read into an ArrayBuffer rather than handing R2 the File:
 * the DOM `File` and workers-types' `Blob` do not line up structurally.
 */
export async function putLogo(bucket: R2Bucket, upload: Extract<LogoUpload, { status: 'ok' }>) {
  await bucket.put(upload.key, await upload.body.arrayBuffer(), {
    httpMetadata: { contentType: upload.contentType }
  });
}

/** Best-effort removal of a replaced logo. Never throws: an orphaned object beats a failed save. */
export async function deleteLogo(bucket: R2Bucket, key: string | null | undefined) {
  if (!key) return;
  try {
    await bucket.delete(key);
  } catch (e) {
    console.error(`logos: could not delete ${key}: ${e instanceof Error ? e.message : e}`);
  }
}
