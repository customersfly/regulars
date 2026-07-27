import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { qrSvg } from '$lib/server/qr';
import type { RequestHandler } from './$types';

/**
 * The signup QR as a downloadable file.
 *
 * A real response with Content-Disposition rather than a `data:` URI on the
 * page: Safari ignores an anchor's `download` attribute for `data:` URIs and
 * navigates to the content instead, which would leave an admin unable to get
 * the file they need to send to a printer. This is the same approach the demo
 * lead CSV export already uses.
 */
export const GET: RequestHandler = async ({ params, url }) => {
  const [row] = await db
    .select({ slug: restaurant.slug })
    .from(restaurant)
    .where(eq(restaurant.id, params.id))
    .limit(1);
  if (!row) error(404, 'Restaurant not found');

  return new Response(qrSvg(`${url.origin}/${row.slug}/vip`), {
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'content-disposition': `attachment; filename="${row.slug}-signup-qr.svg"`
    }
  });
};
