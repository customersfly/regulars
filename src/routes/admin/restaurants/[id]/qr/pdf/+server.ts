import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { getUpload } from '$lib/server/uploads';
import type { RequestHandler } from './$types';

/**
 * The uploaded printable QR PDF, as a download. Addressed by restaurant, not
 * by object key: the URL stays stable while the file gets replaced, which is
 * also why it is `no-store` — unlike /logos/[key], where a key is never reused
 * and the object can be cached immutably. Admin-gated by the hooks guard, like
 * everything under /admin.
 */
export const GET: RequestHandler = async ({ params, platform }) => {
  const [row] = await db
    .select({ slug: restaurant.slug, qrPdfKey: restaurant.qrPdfKey })
    .from(restaurant)
    .where(eq(restaurant.id, params.id))
    .limit(1);
  if (!row) error(404, 'Restaurant not found');
  if (!row.qrPdfKey) error(404, 'No PDF has been uploaded for this restaurant.');

  const env = platform?.env;
  if (!env?.UPLOADS) error(500, 'Uploads are not configured.');

  const object = await getUpload(env, row.qrPdfKey);
  if (!object) error(404, 'The PDF is no longer in storage.');

  // The slug is SLUG_RE-validated on the way in, so it cannot carry a quote or
  // a newline into the header — same reasoning as exportFilename.
  return new Response(object.body as unknown as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${row.slug}-signup-qr.pdf"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store'
    }
  });
};
