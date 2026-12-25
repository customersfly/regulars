import { env } from 'cloudflare:workers';
import { errorCode } from '#lib/server/error-code.js';

/**
 * Uploaded files (logos, printable table cards) in the R2 bucket bound as UPLOADS. `npm run
 * dev` gets a local bucket from the adapter's emulation, persisted under `.cloudflare/`.
 */

/** The part of an R2 bucket this app uses. */
export interface UploadBucket {
  get(key: string, options?: ReadOptions): Promise<StoredUpload | null>;
  put(
    key: string,
    value: ArrayBuffer,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
}

export interface ReadOptions {
  onlyIf?: { etagDoesNotMatch?: string };
}

/** No `body` when a conditional read's condition failed (a 304). */
export interface StoredUpload {
  body?: ReadableStream;
  httpEtag: string;
  httpMetadata?: { contentType?: string };
}

/** A validated file, ready to store. Keys are flat: a route param cannot hold a slash. */
export interface Upload {
  key: string;
  /** From our validation, never the client's claim. */
  contentType: string;
  body: ArrayBuffer | Blob;
}

export function getUpload(key: string, options?: ReadOptions): Promise<StoredUpload | null> {
  return env.UPLOADS.get(key, options);
}

/** A stored object as a response, with `nosniff` so a browser never runs it as something else. */
export function uploadResponse(object: StoredUpload, headers: Record<string, string> = {}) {
  return new Response(object.body, {
    headers: {
      'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });
}

/**
 * Stores the new object, points the row at it, and only then deletes the old one, so a failure
 * can orphan an object but never leave a row naming one that is gone. Resolves to the step
 * that failed, or null.
 */
export async function replaceUpload(
  upload: Upload,
  point: () => Promise<unknown>,
  oldKey: string | null,
): Promise<'store' | 'point' | null> {
  try {
    // As bytes: workerd's R2 refuses the proxied File a remote form hands over.
    const bytes = upload.body instanceof Blob ? await upload.body.arrayBuffer() : upload.body;
    await env.UPLOADS.put(upload.key, bytes, { httpMetadata: { contentType: upload.contentType } });
  } catch (e) {
    console.error(`uploads: storing ${upload.key} failed: ${errorCode(e)}`);
    return 'store';
  }
  try {
    await point();
  } catch (e) {
    console.error(`uploads: pointing at ${upload.key} failed: ${errorCode(e)}`);
    await deleteQuietly(upload.key);
    return 'point';
  }
  if (oldKey) await deleteQuietly(oldKey);
  return null;
}

/** Clears the row's reference, then deletes the object. False when the row could not be cleared. */
export async function removeUpload(key: string, clear: () => Promise<unknown>): Promise<boolean> {
  try {
    await clear();
  } catch (e) {
    console.error(`uploads: unlinking ${key} failed: ${errorCode(e)}`);
    return false;
  }
  await deleteQuietly(key);
  return true;
}

// An orphaned object is cheaper than a failed save, so a failed delete is only logged.
async function deleteQuietly(key: string): Promise<void> {
  try {
    await env.UPLOADS.delete(key);
  } catch (e) {
    console.error(`uploads: deleting ${key} failed: ${errorCode(e)}`);
  }
}
