import type {
  R2Bucket,
  R2Conditional,
  R2GetOptions,
  R2Object,
  R2ObjectBody
} from '@cloudflare/workers-types';

/**
 * Reading an uploaded object — a logo or a printable QR card — from R2.
 *
 * **Every read goes through here; only writes name a bucket directly.** That
 * split is the whole mechanism, and this is why it exists:
 *
 * A preview deployment's database is a Neon *branch* of production, so it
 * holds production's rows — `restaurant.logo_key` and `restaurant.qr_pdf_key`
 * among them — naming objects that live only in production's bucket. R2 has
 * no branching to match, and a preview binds an empty bucket of its own, so
 * every one of those keys was a broken image or a 404 download.
 *
 * The fix is to read through rather than to copy: a preview binds production's
 * bucket a second time as `UPLOADS_FALLBACK` and consults it when its own
 * bucket misses. Never stale, nothing to sync, and no credentials anywhere.
 * Production and local dev bind nothing there, so `?.` makes the whole thing
 * inert outside a preview. `docs/decisions.md` §42 has the alternatives.
 *
 * **Writes never reach the fallback.** `putLogo`/`deleteLogo` and
 * `putQrPdf`/`deleteQrPdf` take an explicit bucket and every caller hands them
 * `platform.env.UPLOADS`. Cloudflare has no read-only R2 binding, so that is a
 * convention rather than a guarantee — the guard in `src/tests/meta.spec.ts`
 * is what keeps `UPLOADS_FALLBACK` from being named anywhere but here.
 *
 * The consequence worth knowing: on a preview, *replacing* a logo stores the
 * new object under a fresh key in the preview's bucket, points the row at it,
 * and then deletes the old key — which, being production's, is not in the
 * preview's bucket at all, so the delete is a no-op miss. The production
 * object survives untouched, and the preview serves its own new one. Removing
 * a logo nulls the column, and `/[slug]/logo` answers with its pixel without
 * consulting either bucket.
 */

type UploadsEnv = { UPLOADS: R2Bucket; UPLOADS_FALLBACK?: R2Bucket };

/**
 * The object at `key`, or null when neither bucket holds it.
 *
 * A miss here means *both* buckets missed, which is what lets the callers keep
 * treating null as a genuine fault: a missing object still 404s rather than
 * quietly degrading, on a preview exactly as in production.
 *
 * Overloaded the way `R2Bucket.get` is, so a conditional read is typed as
 * possibly handing back a bodiless `R2Object`. **The caller only gets that
 * precision by passing `onlyIf` in a call the compiler can see it in.** Handing
 * a single call `{ onlyIf } | undefined` selects the other overload, and a
 * `'body' in object` check downstream quietly becomes dead code to the type
 * checker while remaining live at runtime — see how `/[slug]/logo` branches
 * its two calls rather than folding them into one.
 *
 * A 304 from the preview's own bucket is truthy and short-circuits — the
 * client's copy is good, and there is nothing the fallback could add. A key
 * only production holds misses the preview's bucket outright, and the fallback
 * runs the same conditional itself.
 */
export function getUpload(
  env: UploadsEnv,
  key: string,
  options: R2GetOptions & { onlyIf: R2Conditional | Headers }
): Promise<R2ObjectBody | R2Object | null>;
export function getUpload(
  env: UploadsEnv,
  key: string,
  options?: R2GetOptions
): Promise<R2ObjectBody | null>;
export async function getUpload(
  env: UploadsEnv,
  key: string,
  options?: R2GetOptions
): Promise<R2ObjectBody | R2Object | null> {
  const object = await env.UPLOADS.get(key, options);
  if (object) return object;
  return (await env.UPLOADS_FALLBACK?.get(key, options)) ?? null;
}
