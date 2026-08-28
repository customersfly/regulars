import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { qrSvg } from '$lib/server/qr';
import { qrPng } from '$lib/server/qr-png';
import type { RequestHandler } from './$types';

/**
 * The signup QR as a downloadable file.
 *
 * A real response with Content-Disposition rather than a `data:` URI on the
 * page: Safari ignores an anchor's `download` attribute for `data:` URIs and
 * navigates to the content instead, which would leave an admin unable to get
 * the file they need to send to a printer. This is the same approach the demo
 * lead CSV export already uses.
 *
 * `?format=png` for the raster version — the one that goes into a design tool
 * or a post, where SVG is refused. SVG stays the default so the existing button,
 * the runbook and anyone's bookmark keep meaning what they meant.
 *
 * Lives under `qr/download` because the parent `qr/` route is the page that
 * owns the buttons — a clicked download link sends `accept: text/html`, which
 * a sibling +server.ts would lose to the page in content negotiation.
 */
export const GET: RequestHandler = async ({ params, url }) => {
  const [row] = await db
    .select({ slug: restaurant.slug })
    .from(restaurant)
    .where(eq(restaurant.id, params.id))
    .limit(1);
  if (!row) error(404, 'Restaurant not found');

  const signupUrl = `${url.origin}/${row.slug}/vip`;

  if (url.searchParams.get('format') === 'png') {
    return new Response(await qrPng(signupUrl), {
      headers: {
        'content-type': 'image/png',
        'content-disposition': `attachment; filename="${row.slug}-signup-qr.png"`
      }
    });
  }

  return new Response(qrSvg(signupUrl), {
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'content-disposition': `attachment; filename="${row.slug}-signup-qr.svg"`
    }
  });
};
