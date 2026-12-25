import { error } from '@sveltejs/kit';
import { getUpload, uploadResponse } from '#lib/server/uploads.js';
import type { RequestHandler } from './$types';

/**
 * An uploaded logo. Public, since guest pages carry no session. Keys are random and never
 * reused, so the object caches for good; emails use the stable `/{slug}/logo` instead.
 */
export const GET: RequestHandler = async ({ params }) => {
  // Only logos live here: a card PDF shares the bucket but is not public.
  if (!params.key.startsWith('logo-')) error(404, 'Not found');
  const object = await getUpload(params.key);
  if (!object) error(404, 'Not found');
  return uploadResponse(object, {
    'cache-control': 'public, max-age=31536000, immutable',
    etag: object.httpEtag,
  });
};
