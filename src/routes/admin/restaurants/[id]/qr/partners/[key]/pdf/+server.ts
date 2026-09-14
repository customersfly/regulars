import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { findPartner } from '$lib/server/partners';
import { getUpload } from '$lib/server/uploads';
import type { RequestHandler } from './$types';

/**
 * A partner code's uploaded card, as a download. Addressed by restaurant and
 * key, not by object key — the URL stays stable while the file gets replaced,
 * which is also why it is `no-store`, exactly as the restaurant's own card is
 * (`../../../pdf`). Admin-gated by the hooks guard.
 */
export const GET: RequestHandler = async ({ params, platform }) => {
  const [row] = await db
    .select({ id: restaurant.id, slug: restaurant.slug })
    .from(restaurant)
    .where(eq(restaurant.id, params.id))
    .limit(1);
  if (!row) error(404, 'Restaurant not found');

  const found = await findPartner(row.id, params.key);
  if (!found) error(404, 'There is no partner code with that name.');
  if (!found.qrPdfKey) error(404, 'No card has been uploaded for this partner.');

  const env = platform?.env;
  if (!env?.UPLOADS) error(500, 'Uploads are not configured.');

  const object = await getUpload(env, found.qrPdfKey);
  if (!object) error(404, 'The card is no longer in storage.');

  return new Response(object.body as unknown as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${row.slug}-${found.key}-card.pdf"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store'
    }
  });
};
