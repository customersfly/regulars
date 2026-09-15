import { error } from '@sveltejs/kit';
import { getUpload } from '$lib/server/uploads';
import type { RequestHandler } from './$types';

/**
 * Serves an uploaded restaurant logo from R2. Public, since guest pages carry
 * no session. Keys are random and never reused, so the object caches
 * immutably; guest emails use the stable `/{slug}/logo` instead.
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
      'x-content-type-options': 'nosniff'
    }
  });
};
