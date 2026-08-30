import { error } from '@sveltejs/kit';
import { getUpload } from '$lib/server/uploads';
import type { RequestHandler } from './$types';

/**
 * Serves an uploaded restaurant logo from R2.
 *
 * Deliberately public: these appear on the guest signup and offer pages, which
 * carry no session. Keys are random UUIDs, so a key is not guessable and is
 * never reused — which is also what makes it safe to cache immutably.
 * Replacing a logo writes a new key and deletes the old object, which is why
 * guest *emails* do not link here: they outlive the object, and use the stable
 * `/{slug}/logo` instead (see that route).
 */
export const GET: RequestHandler = async ({ params, platform }) => {
  const env = platform?.env;
  if (!env?.UPLOADS) error(500, 'Uploads are not configured.');

  const object = await getUpload(env, params.key);
  if (!object) error(404, 'Not found');

  return new Response(object.body as unknown as BodyInit, {
    headers: {
      'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'cache-control': 'public, max-age=31536000, immutable',
      etag: object.httpEtag,
      // We only ever store a checked image type, but this keeps a browser from
      // second-guessing that on our own origin.
      'x-content-type-options': 'nosniff'
    }
  });
};
