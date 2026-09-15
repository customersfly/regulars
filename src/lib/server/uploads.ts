import type {
  R2Bucket,
  R2Conditional,
  R2GetOptions,
  R2Object,
  R2ObjectBody
} from '@cloudflare/workers-types';

/**
 * Every read of an uploaded object goes through here; only writes name a
 * bucket directly. A preview's database is a Neon branch of production, so
 * its rows name objects that live only in production's bucket; a preview
 * binds that bucket read-through as `UPLOADS_FALLBACK`. Cloudflare has no
 * read-only R2 binding, so the guard in `src/tests/meta.spec.ts` keeps the
 * name out of every other module. See docs/decisions.md, "A preview reads
 * uploads through".
 */

type UploadsEnv = { UPLOADS: R2Bucket; UPLOADS_FALLBACK?: R2Bucket };

/**
 * The object at `key`, or null when neither bucket holds it. Overloaded the
 * way `R2Bucket.get` is: a conditional read is typed as possibly returning a
 * bodiless `R2Object` only when `onlyIf` is passed in a call the compiler can
 * see it in, so `/[slug]/logo` branches its two calls rather than folding
 * them into one.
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
