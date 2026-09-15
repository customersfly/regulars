import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { qrSvg } from '$lib/server/qr';
import { qrPng } from '$lib/server/qr-png';
import type { RequestHandler } from './$types';

/**
 * The signup QR as a downloadable file: a real response with Content-Disposition,
 * since Safari ignores `download` on `data:` URIs. `?format=png` for the raster;
 * SVG by default. Under `qr/download` because a clicked download link negotiates
 * as HTML and a sibling +server.ts would lose to the page.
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
