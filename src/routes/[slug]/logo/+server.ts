import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { getUpload } from '$lib/server/uploads';
import type { RequestHandler } from './$types';

/**
 * A restaurant's current logo at an address that never changes: the URL the
 * emails carry, since mail outlives the `/logos/<key>` object. `no-cache`, not
 * `max-age`, or a replaced logo keeps showing the old one from the browser
 * cache. A removed logo serves a transparent pixel rather than a 404, because
 * sent mail still carries the `<img>`. Public, like `/logos/<key>`.
 * See docs/decisions.md, "Guest emails carry the logo".
 */

/** A 1×1 transparent PNG, hand-encoded: no raster library runs on workerd. */
// prettier-ignore
const TRANSPARENT_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0b, 0x49, 0x44, 0x41, 0x54, 0x78, 0xda, 0x63, 0x60, 0x00, 0x02, 0x00,
  0x00, 0x05, 0x00, 0x01, 0xe9, 0xfa, 0xdc, 0xd8, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82
]);

const CACHE = 'public, no-cache';

const pixel = () =>
  new Response(TRANSPARENT_PNG, {
    headers: {
      'content-type': 'image/png',
      'cache-control': CACHE,
      'x-content-type-options': 'nosniff'
    }
  });

async function currentKey(slug: string): Promise<string | null | undefined> {
  const [row] = await db
    .select({ logoKey: restaurant.logoKey })
    .from(restaurant)
    .where(eq(restaurant.slug, slug))
    .limit(1);
  // undefined: no such restaurant; null: one with no logo.
  return row ? row.logoKey : undefined;
}

export const GET: RequestHandler = async ({ params, platform, request }) => {
  let key = await currentKey(params.slug);
  if (key === undefined) error(404, 'Not found');
  if (!key) return pixel();

  const env = platform?.env;
  if (!env?.UPLOADS) error(500, 'Uploads are not configured.');

  // `etagDoesNotMatch` wants the bare etag: no quotes, no weak `W/`.
  // The two `getUpload` calls stay separate: it is overloaded like
  // `R2Bucket.get`, and only the `onlyIf` branch is typed as possibly
  // returning a bodiless `R2Object`, which the `'body' in object` check needs.
  const inm = request.headers.get('if-none-match');
  const onlyIf = inm
    ? { etagDoesNotMatch: inm.replace(/^W\//, '').replaceAll('"', '') }
    : undefined;
  const read = (k: string) => (onlyIf ? getUpload(env, k, { onlyIf }) : getUpload(env, k));

  let object = await read(key);

  if (!object) {
    // A replace (put new, point row, delete old) can land between the row read
    // and the object read, so re-read the row once and follow it.
    const fresh = await currentKey(params.slug);
    if (fresh === undefined) error(404, 'Not found');
    if (!fresh) return pixel();
    if (fresh === key) error(404, 'Not found');
    key = fresh;
    object = await read(key);
    if (!object) error(404, 'Not found');
  }

  const headers = {
    'cache-control': CACHE,
    etag: object.httpEtag,
    'x-content-type-options': 'nosniff'
  };
  if (!('body' in object)) return new Response(null, { status: 304, headers });
  return new Response(object.body as unknown as BodyInit, {
    headers: {
      ...headers,
      'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream'
    }
  });
};
