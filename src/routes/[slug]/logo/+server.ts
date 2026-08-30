import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { getUpload } from '$lib/server/uploads';
import type { RequestHandler } from './$types';

/**
 * A restaurant's *current* logo, at an address that never changes.
 *
 * This is the URL the emails carry. An email is delivered once and kept for
 * years, so it cannot point at `/logos/<key>`: replacing the logo writes a new
 * key and deletes the old object, and every message already in an inbox would
 * turn into a broken image. Named by slug, the same `<img>` shows whatever the
 * restaurant's logo is *today* — swap it and old mail follows.
 *
 * The pages keep `/logos/<key>`: they re-render with the new key on the spot,
 * so they get to cache the object immutably. This one cannot — its content is
 * meant to change — so it is `no-cache`: clients keep a copy but revalidate
 * it on every use, and the answer is a bodiless 304 from R2's own conditional
 * get whenever nothing changed. A `max-age` was tried first and showed its
 * cost in the first minute: the owner uploaded a new logo and their own
 * automation preview kept showing the old one from the browser cache. Mail
 * opens are cheap enough this way; a wrong logo on screen is not.
 *
 * A restaurant that has *removed* its logo gets a transparent pixel here
 * rather than a 404: the email already sent still has an `<img>` in its
 * masthead, and an empty 64px box over the printed name reads as nothing,
 * where a broken-image icon reads as a fault. Served without touching R2, so
 * it works even where the bucket is unbound.
 *
 * Deliberately public, like `/logos/<key>` — guest mail carries no session —
 * and the slug is already public on every table QR.
 */

/** A 1×1 fully transparent RGBA PNG, 68 bytes. Hand-encoded: no raster library runs on workerd (decisions.md §33). */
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

  // R2 evaluates the condition itself and hands back metadata without a body
  // when the client's copy is still good — so a 304 costs no object read.
  // `httpEtag` is the quoted form browsers send back; `etagDoesNotMatch` wants
  // the bare one, and a weak validator's `W/` has to go too.
  //
  // The two calls are kept apart rather than folded into one with an optional
  // argument, and that is load-bearing: `getUpload` is overloaded like
  // `R2Bucket.get`, so only the branch that passes `onlyIf` is typed as
  // possibly returning a bodiless `R2Object`. Passing `{ onlyIf } | undefined`
  // to a single call selects the other overload, and the `'body' in object`
  // check below silently becomes dead code to the type checker while staying
  // live at runtime — which is exactly how someone comes to delete it.
  const inm = request.headers.get('if-none-match');
  const onlyIf = inm
    ? { etagDoesNotMatch: inm.replace(/^W\//, '').replaceAll('"', '') }
    : undefined;
  const read = (k: string) => (onlyIf ? getUpload(env, k, { onlyIf }) : getUpload(env, k));

  let object = await read(key);

  if (!object) {
    // The row and the object are read in two steps, and a replace or a remove
    // (put new → point row → delete old) can land between them: the key read
    // a moment ago then names an object that is already gone. That is the one
    // case this URL exists to never 404 on, so re-read the row once and follow
    // it — to the new object, or to the pixel if the logo was removed. Only a
    // row still pointing at the missing key is a genuine 404. This recovery
    // sits *above* the fallback, not beside it: `getUpload` has already tried
    // both buckets, so reaching here means the key is nowhere, which is the
    // same thing it meant before a preview had two.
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
