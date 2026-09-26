import { error } from '@sveltejs/kit';
import type {
  R2Bucket,
  R2Conditional,
  R2GetOptions,
  R2Object,
  R2ObjectBody
} from '@cloudflare/workers-types';
import { logError } from './log';

/**
 * Every read of an uploaded object goes through here; writes are handed the
 * bucket their caller names (`UPLOADS`), never the fallback. A preview's
 * database is a Neon branch of production, so its rows name objects that live
 * only in production's bucket; a preview binds that bucket read-through as
 * `UPLOADS_FALLBACK`. Cloudflare has no read-only R2 binding, so the guard in
 * `src/tests/meta.spec.ts` keeps the name out of every other module. See
 * docs/decisions.md, "A preview reads uploads through".
 */

/**
 * The object at `key`, or null when neither bucket holds it; a 500 when no
 * bucket is bound, which is the deployment's fault, not a missing object.
 * Overloaded the way `R2Bucket.get` is: a conditional read is typed as possibly
 * returning a bodiless `R2Object` only when `onlyIf` is passed in a call the
 * compiler can see it in, so `/[slug]/logo` branches its two calls rather than
 * folding them into one.
 */
export function getUpload(
  platform: App.Platform | undefined,
  key: string,
  options: R2GetOptions & { onlyIf: R2Conditional | Headers }
): Promise<R2ObjectBody | R2Object | null>;
export function getUpload(
  platform: App.Platform | undefined,
  key: string,
  options?: R2GetOptions
): Promise<R2ObjectBody | null>;
export async function getUpload(
  platform: App.Platform | undefined,
  key: string,
  options?: R2GetOptions
): Promise<R2ObjectBody | R2Object | null> {
  const env = platform?.env;
  if (!env?.UPLOADS) error(500, 'Uploads are not configured.');
  const object = await env.UPLOADS.get(key, options);
  if (object) return object;
  return (await env.UPLOADS_FALLBACK?.get(key, options)) ?? null;
}

/**
 * A stored object as the response body. `nosniff` always, so a browser never
 * second-guesses the stored type into something it would run; the cast bridges
 * workers-types' stream and the DOM's `BodyInit`.
 */
export function uploadResponse(object: R2ObjectBody, headers: Record<string, string>): Response {
  return new Response(object.body as unknown as BodyInit, {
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
 * Stores the object. A Blob is read into an ArrayBuffer rather than handed to
 * R2: the DOM `File` and workers-types' `Blob` do not line up structurally.
 */
export async function putUpload(bucket: R2Bucket, upload: Upload): Promise<void> {
  const body = upload.body instanceof Blob ? await upload.body.arrayBuffer() : upload.body;
  await bucket.put(upload.key, body, { httpMetadata: { contentType: upload.contentType } });
}

/**
 * Best-effort removal of an object no row points at any more. Never throws: an
 * orphaned object is cheaper than failing a save that has otherwise succeeded.
 */
export async function deleteUpload(bucket: R2Bucket, key: string | null): Promise<void> {
  if (!key) return;
  try {
    await bucket.delete(key);
  } catch (e) {
    logError(`uploads: could not delete ${key}`, e);
  }
}

/**
 * Swaps the object a row points at: stores the new one, points the row at it
 * (`point`), and only then deletes the old one, so a failure part-way can
 * orphan an object but never leave the row naming one that is gone. Resolves
 * to the step that failed, or null.
 */
export async function replaceUpload(
  bucket: R2Bucket,
  upload: Upload,
  point: () => Promise<unknown>,
  oldKey: string | null
): Promise<'store' | 'point' | null> {
  try {
    await putUpload(bucket, upload);
  } catch (e) {
    logError(`uploads: storing ${upload.key} failed`, e);
    return 'store';
  }
  try {
    await point();
  } catch (e) {
    logError(`uploads: pointing at ${upload.key} failed`, e);
    await deleteUpload(bucket, upload.key);
    return 'point';
  }
  await deleteUpload(bucket, oldKey);
  return null;
}

/**
 * Clears the row's reference (`clear`), then deletes the object: the reverse
 * order could leave a row pointing at a deleted one. False when the row could
 * not be cleared. An unbound bucket only skips the delete.
 */
export async function removeUpload(
  bucket: R2Bucket | undefined,
  key: string,
  clear: () => Promise<unknown>
): Promise<boolean> {
  try {
    await clear();
  } catch (e) {
    logError(`uploads: unlinking ${key} failed`, e);
    return false;
  }
  if (bucket) await deleteUpload(bucket, key);
  return true;
}
