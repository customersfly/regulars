import { error } from '@sveltejs/kit';
import { getUpload, uploadResponse } from '#lib/server/uploads.js';
import type { RequestHandler } from './$types';

/**
 * Serves an uploaded restaurant logo from R2. Public, since guest pages carry
 * no session. Keys are random and never reused, so the object caches
 * immutably; guest emails use the stable `/{slug}/logo` instead.
 */
export const GET: RequestHandler = async ({ params }) => {
  const object = await getUpload(params.key);
  if (!object) error(404, 'Not found');

  return uploadResponse(object, {
    'cache-control': 'public, max-age=31536000, immutable',
    etag: object.httpEtag
  });
};
