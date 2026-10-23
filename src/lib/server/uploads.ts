import { error, invalid } from '@sveltejs/kit';
import type { RemoteFormInvalidField } from '$app/server';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import * as v from 'valibot';
import { db } from './db';
import { partner, restaurant } from './db/schema';
import { logError } from './log';

/** A card form's one field, for `uploadCard`: the PDF, left out when none was chosen. */
export const cardPdf = v.object({ pdf: v.optional(v.file()) });

/**
 * Uploaded files in R2: restaurant logos and printable cards. The Worker's
 * bindings are read here and nowhere else, and every read goes through
 * `getUpload`. A preview's database is a Neon branch of production, so its
 * rows name objects only production's bucket holds; a preview binds that
 * bucket read-through as `UPLOADS_FALLBACK`, which `meta.spec.ts` keeps out of
 * every other module. See docs/decisions.md, "A preview reads uploads through".
 */

/**
 * The part of an R2 binding this app uses, in DOM types. Declared here rather
 * than taken from workers-types, whose `ReadableStream` and `Blob` do not line
 * up with the DOM's that SvelteKit and `Response` speak.
 */
export interface UploadBucket {
  get(key: string, options?: UploadReadOptions): Promise<StoredUpload | null>;
  put(
    key: string,
    value: ArrayBuffer | Blob,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
}

export interface UploadReadOptions {
  onlyIf?: { etagDoesNotMatch?: string };
}

/** No `body` when a conditional read's condition failed (a 304). */
export interface StoredUpload {
  body?: ReadableStream;
  httpEtag: string;
  httpMetadata?: { contentType?: string };
}

/** The bucket every write goes to, or undefined on a deployment (or test) that binds none. */
export const uploadsBucket = (): UploadBucket | undefined => env.UPLOADS;

/**
 * The object at `key`, or null when neither bucket holds it; a 500 when no
 * bucket is bound. A conditional read that fails its condition returns the
 * object without a `body`.
 */
export async function getUpload(
  key: string,
  options?: UploadReadOptions
): Promise<StoredUpload | null> {
  const bucket = uploadsBucket();
  if (!bucket) error(500, 'Uploads are not configured.');
  const object = await bucket.get(key, options);
  if (object) return object;
  return (await env.UPLOADS_FALLBACK?.get(key, options)) ?? null;
}

/** A stored object as the response body, with `nosniff` so a browser never runs it as something else. */
export function uploadResponse(object: StoredUpload, headers: Record<string, string>): Response {
  return new Response(object.body, {
    headers: {
      'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      ...headers
    }
  });
}

/** A validated file, ready to store. The key is flat: an R2 route param cannot contain a slash. */
export interface Upload {
  key: string;
  /** Ours, from validation, never the client's. */
  contentType: string;
  body: ArrayBuffer | Blob;
}

/**
 * Stores `upload`; throws when no bucket is bound. A Blob goes in as its bytes:
 * a remote form's file is Kit's `LazyFile` behind a Proxy, which passes
 * `instanceof File` but which workerd's `R2Bucket.put` refuses as not a Blob.
 * Dev's platform proxy serializes it, so only a deployment shows the failure.
 */
export async function putUpload(upload: Upload): Promise<void> {
  const bucket = uploadsBucket();
  if (!bucket) throw new Error('Uploads are not configured.');
  const body = upload.body instanceof Blob ? await upload.body.arrayBuffer() : upload.body;
  await bucket.put(upload.key, body, { httpMetadata: { contentType: upload.contentType } });
}

/**
 * Best-effort removal of an object no row points at. Never throws: an orphan
 * is cheaper than a failed save. An unbound bucket skips the delete.
 */
export async function deleteUpload(key: string | null): Promise<void> {
  const bucket = uploadsBucket();
  if (!key || !bucket) return;
  try {
    await bucket.delete(key);
  } catch (e) {
    logError(`uploads: could not delete ${key}`, e);
  }
}

/**
 * Stores the new object, points the row at it (`point`), and only then
 * deletes the old one, so a failure can orphan an object but never leave a
 * row naming one that is gone. Resolves to the step that failed, or null.
 */
export async function replaceUpload(
  upload: Upload,
  point: () => Promise<unknown>,
  oldKey: string | null
): Promise<'store' | 'point' | null> {
  try {
    await putUpload(upload);
  } catch (e) {
    logError(`uploads: storing ${upload.key} failed`, e);
    return 'store';
  }
  try {
    await point();
  } catch (e) {
    logError(`uploads: pointing at ${upload.key} failed`, e);
    await deleteUpload(upload.key);
    return 'point';
  }
  await deleteUpload(oldKey);
  return null;
}

/**
 * Clears the row's reference (`clear`), then deletes the object. False when
 * the row could not be cleared. An unbound bucket only skips the delete.
 */
export async function removeUpload(key: string, clear: () => Promise<unknown>): Promise<boolean> {
  try {
    await clear();
  } catch (e) {
    logError(`uploads: unlinking ${key} failed`, e);
    return false;
  }
  await deleteUpload(key);
  return true;
}

// Logos. Served at `/logos/<key>` for pages (immutable, random key) and at
// `/<slug>/logo` for emails, which outlive the object.

/**
 * The absolute URL an email puts in its `<img>`, or undefined without a logo.
 * Built from the request origin, never `SITE_URL`, so a preview points at the
 * deployment that holds the object.
 */
export function logoUrl(
  origin: string,
  rest: { slug: string; logoKey: string | null | undefined }
): string | undefined {
  return rest.logoKey ? `${origin}/${rest.slug}/logo` : undefined;
}

// Raster only: an SVG can carry script and these are served from our origin.
const LOGO_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp'
};

export const LOGO_ACCEPT_ATTR = Object.keys(LOGO_TYPES).join(',');

export type LogoUpload =
  { status: 'none' } | { status: 'invalid'; message: string } | ({ status: 'ok' } & Upload);

/** Validates a logo from a form field. An empty file input submits a File of size 0. */
export function readLogoUpload(value: FormDataEntryValue | null): LogoUpload {
  if (!(value instanceof File) || value.size === 0) return { status: 'none' };
  const extension = LOGO_TYPES[value.type];
  if (!extension) {
    return { status: 'invalid', message: 'Logo must be a PNG, JPEG or WebP image.' };
  }
  if (value.size > 2 * 1024 * 1024) {
    return { status: 'invalid', message: 'Logo must be 2 MB or smaller.' };
  }
  return {
    status: 'ok',
    key: `${crypto.randomUUID()}.${extension}`,
    contentType: value.type,
    body: value
  };
}

// Printable cards: a PDF designed outside the app (no PDF library runs on
// workerd) and stored here, for the restaurant's table and each partner's window.

export const CARD_ACCEPT_ATTR = 'application/pdf,.pdf';

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

type CardUpload =
  | { status: 'none' }
  | { status: 'invalid'; message: string }
  | ({ status: 'ok'; body: ArrayBuffer } & Upload);

/** Validates a card PDF by its magic bytes, never the client's MIME type. */
export async function readCardUpload(value: FormDataEntryValue | null): Promise<CardUpload> {
  if (!(value instanceof File) || value.size === 0) return { status: 'none' };
  if (value.size > 10 * 1024 * 1024) {
    return { status: 'invalid', message: 'The PDF must be 10 MB or smaller.' };
  }
  const body = await value.arrayBuffer();
  const head = new Uint8Array(body, 0, Math.min(PDF_MAGIC.length, body.byteLength));
  if (PDF_MAGIC.some((byte, i) => head[i] !== byte)) {
    return { status: 'invalid', message: "That file isn't a PDF." };
  }
  return {
    status: 'ok',
    key: `qr-pdf-${crypto.randomUUID()}.pdf`,
    contentType: 'application/pdf',
    body
  };
}

/** Points a card's row at a stored PDF, or at none. */
type SetCardKey = (key: string | null) => Promise<unknown>;

const cardColumns = (key: string | null) => ({
  qrPdfKey: key,
  qrPdfUploadedAt: key ? new Date() : null
});

export function restaurantCard(id: string): SetCardKey {
  return (key) => db.update(restaurant).set(cardColumns(key)).where(eq(restaurant.id, id));
}

export function partnerCard(id: string): SetCardKey {
  return (key) => db.update(partner).set(cardColumns(key)).where(eq(partner.id, id));
}

/** What a card form's handler gets to refuse its `pdf` field with. */
type CardIssue = RemoteFormInvalidField<{ pdf?: File }>;

/** The `uploadPdf` remote form every card shares, given its validated `pdf`. */
export async function uploadCard(
  pdf: File | undefined,
  issue: CardIssue,
  oldKey: string | null,
  setKey: SetCardKey
) {
  const upload = await readCardUpload(pdf ?? null);
  if (upload.status === 'none') invalid(issue.pdf('Choose a PDF file first.'));
  if (upload.status === 'invalid') invalid(issue.pdf(upload.message));
  if (!uploadsBucket()) invalid('Uploads are not configured.');

  const failed = await replaceUpload(upload, () => setKey(upload.key), oldKey);
  if (failed === 'store') invalid("Couldn't upload that PDF.");
  if (failed === 'point') invalid("Couldn't save that PDF just now.");
  return { uploaded: true as const };
}

/** The `removePdf` remote form. A card already gone is the outcome asked for. */
export async function removeCard(oldKey: string | null, setKey: SetCardKey) {
  if (!oldKey) return { removed: true as const };
  const removed = await removeUpload(oldKey, () => setKey(null));
  if (!removed) invalid("Couldn't remove the PDF just now.");
  return { removed: true as const };
}
